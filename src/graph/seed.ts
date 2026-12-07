// Build a store from a source folder holding messages.jsonl and facts.json.
// Every write goes through parameters and UNWIND batches. A quoted commitment
// or approval must be an exact substring of its source text, or seeding fails.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Store } from "./store.ts";
import { SCHEMA } from "./schema.ts";
import { dt } from "./time.ts";
import { aliasCovers } from "../engine/text.ts";

export type MessageStatus = "SENT" | "DRAFT" | "INTERNAL" | "CLIENT";

export interface MessageIn {
  id: string;
  at: string;
  channel: "email" | "chat" | "internal" | "call-note";
  status: MessageStatus;
  from: string;
  threadId: string;
  text: string;
  sentVersionOf?: string;
}

export interface CommitmentIn {
  id: string;
  deliverable: string;
  effect: string;
  covers: string[];
  forbids?: string[];
  /** A message id, or ... */
  source?: string;
  /** ... a clause id inside a document. Exactly one of the two. */
  sourceClause?: string;
  quote: string;
  conditions: string[];
  /** The words of the promise that state its condition, e.g. "If you approve the SMS quote (Q-3)". */
  conditionText?: string;
}

export interface FactsIn {
  parties: { id: string; name: string; side: "client" | "agency"; org: string }[];
  deliverables: { id: string; name: string }[];
  aliases: { id: string; text: string; deliverable: string; validFrom: string; source: string; link: string }[];
  documents?: {
    id: string;
    title: string;
    sentIn: string;
    acceptedIn?: string;
    acceptLink?: string;
    clauses: { id: string; label: string; text: string }[];
  }[];
  /** by: who can settle the condition (the client approves a quote; the agency delivers something). */
  conditions?: { id: string; label: string; by: "client" | "agency"; satisfiedBy?: string; failedBy?: string }[];
  commitments: CommitmentIn[];
  approvals?: {
    id: string;
    /** The work approved, in the client's words; must appear in the quote. */
    work: string;
    deliverable: string;
    covers: string[];
    amount: number;
    currency: string;
    source: string;
    quote: string;
    link: string;
  }[];
  quotes: {
    id: string;
    at: string;
    title: string;
    lines: { id: string; n: number; text: string; changeKind: string; hours: number; touches?: string[] }[];
  }[];
}

export function readSource(dir: string): { messages: MessageIn[]; facts: FactsIn } {
  const messages = readFileSync(join(dir, "messages.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l, i) => {
      try {
        return JSON.parse(l) as MessageIn;
      } catch {
        throw new Error(`${dir}/messages.jsonl line ${i + 1} is not valid JSON`);
      }
    });
  const facts = JSON.parse(readFileSync(join(dir, "facts.json"), "utf8")) as FactsIn;
  return { messages, facts };
}

function quoteSpan(text: string, quote: string, what: string): { start: number; end: number } {
  const start = text.indexOf(quote);
  if (start < 0) throw new Error(`${what}: quote is not an exact substring of its source: "${quote}"`);
  return { start, end: start + quote.length };
}

export function seedStore(store: Store, source: { messages: MessageIn[]; facts: FactsIn }): void {
  const { messages, facts } = source;
  const documents = facts.documents ?? [];
  const conditions = facts.conditions ?? [];
  const approvals = facts.approvals ?? [];
  const msgById = new Map(messages.map((m) => [m.id, m]));
  const clauseById = new Map(documents.flatMap((d) => d.clauses.map((c) => [c.id, c] as const)));
  const need = (id: string, what: string) => {
    if (!msgById.has(id)) throw new Error(`${what} cites unknown message ${id}`);
    return msgById.get(id)!;
  };

  // Validate every citation before writing anything.
  const commitmentRows = facts.commitments.map((c) => {
    if (Boolean(c.source) === Boolean(c.sourceClause)) {
      throw new Error(`Commitment ${c.id} needs exactly one of source or sourceClause`);
    }
    const text = c.source ? need(c.source, `Commitment ${c.id}`).text : clauseById.get(c.sourceClause!)?.text;
    if (text === undefined) throw new Error(`Commitment ${c.id} cites unknown clause ${c.sourceClause}`);
    const span = quoteSpan(text, c.quote, `Commitment ${c.id}`);
    return { ...c, forbids: c.forbids ?? [], quoteStart: span.start, quoteEnd: span.end };
  });
  const approvalRows = approvals.map((a) => {
    const span = quoteSpan(need(a.source, `Approval ${a.id}`).text, a.quote, `Approval ${a.id}`);
    return { ...a, quoteStart: span.start, quoteEnd: span.end };
  });
  for (const a of facts.aliases) need(a.source, `Alias ${a.id}`);
  for (const d of documents) {
    need(d.sentIn, `Document ${d.id}`);
    if (d.acceptedIn) need(d.acceptedIn, `Document ${d.id}`);
  }

  for (const statement of SCHEMA) store.run(statement);

  store.run(`UNWIND $rows AS p CREATE (:Party {id: p.id, name: p.name, side: p.side, org: p.org})`, {
    rows: facts.parties,
  });

  const ordered = [...messages].sort((a, b) => a.at.localeCompare(b.at));
  store.run(
    `UNWIND $rows AS m
     MATCH (p:Party {id: m.from})
     CREATE (msg:Message {id: m.id, at: m.at, channel: m.channel, status: m.status,
                          threadId: m.threadId, text: m.text})
     CREATE (msg)-[:BY {id: 'BY-' + m.id}]->(p)`,
    { rows: ordered.map((m) => ({ ...m, at: dt(m.at) })) },
  );
  // Thread order: each message replies to the previous one in its thread.
  const replies: { id: string; prev: string }[] = [];
  const lastInThread = new Map<string, string>();
  for (const m of ordered) {
    const prev = lastInThread.get(m.threadId);
    if (prev) replies.push({ id: m.id, prev });
    lastInThread.set(m.threadId, m.id);
  }
  store.run(
    `UNWIND $rows AS r
     MATCH (m:Message {id: r.id}), (p:Message {id: r.prev})
     CREATE (m)-[:REPLY_TO {id: 'REPLY-' + r.id}]->(p)`,
    { rows: replies },
  );

  store.run(`UNWIND $rows AS d CREATE (:Deliverable {id: d.id, name: d.name})`, { rows: facts.deliverables });

  store.run(
    `UNWIND $rows AS a
     MATCH (d:Deliverable {id: a.deliverable}), (src:Message {id: a.source})
     CREATE (al:Alias {id: a.id, text: a.text})
     CREATE (al)-[:NAMES {id: a.link, validFrom: a.validFrom}]->(d)
     CREATE (al)-[:FROM {id: 'FROM-' + a.id}]->(src)`,
    { rows: facts.aliases.map((a) => ({ ...a, validFrom: dt(a.validFrom) })) },
  );

  // Which deliverables each message talks about, under any name valid on its date.
  const mentions: { m: string; d: string }[] = [];
  for (const m of ordered) {
    const seen = new Set<string>();
    for (const a of facts.aliases) {
      if (a.validFrom <= m.at && !seen.has(a.deliverable) && aliasCovers(a.text, m.text)) {
        seen.add(a.deliverable);
        mentions.push({ m: m.id, d: a.deliverable });
      }
    }
  }
  store.run(
    `UNWIND $rows AS r
     MATCH (m:Message {id: r.m}), (d:Deliverable {id: r.d})
     CREATE (m)-[:MENTIONS {id: 'MENTIONS-' + r.m + '-' + r.d}]->(d)`,
    { rows: mentions },
  );

  for (const d of documents) {
    store.run(
      `MATCH (sent:Message {id: $sentIn})
       CREATE (doc:Document {id: $id, title: $title})
       CREATE (doc)-[:SENT_IN {id: 'SENT-' + $id}]->(sent)
       WITH doc
       UNWIND $clauses AS c
       CREATE (:Clause {id: c.id, label: c.label, text: c.text})-[:PART_OF {id: 'PART-' + c.id}]->(doc)`,
      { id: d.id, title: d.title, sentIn: d.sentIn, clauses: d.clauses },
    );
    if (d.acceptedIn) {
      store.run(
        `MATCH (doc:Document {id: $id}), (m:Message {id: $acceptedIn})
         CREATE (doc)-[:ACCEPTED_IN {id: $link}]->(m)`,
        { id: d.id, acceptedIn: d.acceptedIn, link: d.acceptLink ?? `ACCEPTED-${d.id}` },
      );
    }
  }

  store.run(`UNWIND $rows AS c CREATE (:Condition {id: c.id, label: c.label, by: c.by})`, { rows: conditions });
  for (const c of conditions) {
    for (const [rel, msg] of [["SATISFIED_BY", c.satisfiedBy], ["FAILED_BY", c.failedBy]] as const) {
      if (!msg) continue;
      need(msg, `Condition ${c.id}`);
      store.run(
        `MATCH (c:Condition {id: $id}), (m:Message {id: $msg})
         CREATE (c)-[:${rel} {id: $link}]->(m)`,
        { id: c.id, msg, link: `${rel}-${c.id}` },
      );
    }
  }

  store.run(
    `UNWIND $rows AS c
     MATCH (d:Deliverable {id: c.deliverable})
     CREATE (k:Commitment {id: c.id, effect: c.effect, covers: c.covers, forbids: c.forbids, quote: c.quote,
                           conditionText: c.conditionText})
     CREATE (k)-[:ABOUT {id: 'ABOUT-' + c.id}]->(d)
     WITH k, c
     OPTIONAL MATCH (m:Message {id: c.source})
     OPTIONAL MATCH (cl:Clause {id: c.sourceClause})
     WITH k, c, coalesce(m, cl) AS src
     CREATE (k)-[:FROM {id: 'FROM-' + c.id, quoteStart: c.quoteStart, quoteEnd: c.quoteEnd}]->(src)
     WITH k, c
     UNWIND c.conditions AS condId
     MATCH (cond:Condition {id: condId})
     CREATE (k)-[:REQUIRES {id: 'REQUIRES-' + c.id + '-' + condId}]->(cond)`,
    {
      rows: commitmentRows.map((c) => ({
        ...c,
        source: c.source ?? null,
        sourceClause: c.sourceClause ?? null,
        conditionText: c.conditionText ?? null,
      })),
    },
  );

  store.run(
    `UNWIND $rows AS a
     MATCH (d:Deliverable {id: a.deliverable}), (m:Message {id: a.source})
     CREATE (pa:PriceApproval {id: a.id, work: a.work, covers: a.covers, amount: a.amount, currency: a.currency, quote: a.quote})
     CREATE (pa)-[:FOR {id: a.link}]->(d)
     CREATE (pa)-[:FROM {id: 'FROM-' + a.id, quoteStart: a.quoteStart, quoteEnd: a.quoteEnd}]->(m)`,
    { rows: approvalRows },
  );

  for (const q of facts.quotes) {
    store.run(
      `CREATE (q:Quote {id: $id, at: $at, title: $title})
       WITH q
       UNWIND $lines AS l
       CREATE (q)-[:HAS_LINE {id: 'HAS-' + l.id}]->
              (:QuoteLine {id: l.id, n: l.n, text: l.text, changeKind: l.changeKind,
                           hours: l.hours, touches: l.touches})`,
      { id: q.id, at: dt(q.at), title: q.title, lines: q.lines.map((l) => ({ ...l, touches: l.touches ?? [] })) },
    );
  }

  store.checkpoint();
}
