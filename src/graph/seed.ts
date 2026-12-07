// Build a store from a source folder holding messages.jsonl and facts.json.
// Every write goes through parameters and UNWIND batches. A commitment's
// quote must be an exact substring of its source message, or seeding fails.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Store } from "./db.ts";
import { SCHEMA } from "./schema.ts";
import { dt } from "./time.ts";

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

export interface FactsIn {
  parties: { id: string; name: string; side: "client" | "agency"; org: string }[];
  deliverables: { id: string; name: string }[];
  aliases: {
    id: string;
    text: string;
    deliverable: string;
    validFrom: string;
    source: string;
    link: string;
  }[];
  commitments: {
    id: string;
    deliverable: string;
    effect: string;
    covers: string[];
    source: string;
    quote: string;
    conditions: string[];
  }[];
  quotes: {
    id: string;
    at: string;
    title: string;
    lines: { id: string; n: number; text: string; changeKind: string; hours: number }[];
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

export function seedStore(store: Store, source: { messages: MessageIn[]; facts: FactsIn }): void {
  const { messages, facts } = source;
  const byId = new Map(messages.map((m) => [m.id, m]));

  for (const c of facts.commitments) {
    const m = byId.get(c.source);
    if (!m) throw new Error(`Commitment ${c.id} cites unknown message ${c.source}`);
    const start = m.text.indexOf(c.quote);
    if (start < 0) {
      throw new Error(`Commitment ${c.id}: quote is not an exact substring of ${c.source}: "${c.quote}"`);
    }
  }
  for (const a of facts.aliases) {
    if (!byId.has(a.source)) throw new Error(`Alias ${a.id} cites unknown message ${a.source}`);
  }

  for (const statement of SCHEMA) store.run(statement);

  store.run(
    `UNWIND $rows AS p
     CREATE (:Party {id: p.id, name: p.name, side: p.side, org: p.org})`,
    { rows: facts.parties },
  );

  const ordered = [...messages].sort((a, b) => a.at.localeCompare(b.at));
  store.run(
    `UNWIND $rows AS m
     MATCH (p:Party {id: m.from})
     CREATE (msg:Message {id: m.id, at: m.at, channel: m.channel, status: m.status,
                          threadId: m.threadId, text: m.text})
     CREATE (msg)-[:BY {id: 'BY-' + m.id}]->(p)`,
    { rows: ordered.map((m) => ({ ...m, at: dt(m.at) })) },
  );

  store.run(
    `UNWIND $rows AS d CREATE (:Deliverable {id: d.id, name: d.name})`,
    { rows: facts.deliverables },
  );

  store.run(
    `UNWIND $rows AS a
     MATCH (d:Deliverable {id: a.deliverable}), (src:Message {id: a.source})
     CREATE (al:Alias {id: a.id, text: a.text})
     CREATE (al)-[:NAMES {id: a.link, validFrom: a.validFrom}]->(d)
     CREATE (al)-[:FROM {id: 'FROM-' + a.id}]->(src)`,
    { rows: facts.aliases.map((a) => ({ ...a, validFrom: dt(a.validFrom) })) },
  );

  store.run(
    `UNWIND $rows AS c
     MATCH (d:Deliverable {id: c.deliverable}), (src:Message {id: c.source})
     CREATE (k:Commitment {id: c.id, effect: c.effect, covers: c.covers, quote: c.quote})
     CREATE (k)-[:ABOUT {id: 'ABOUT-' + c.id}]->(d)
     CREATE (k)-[:FROM {id: 'FROM-' + c.id, quoteStart: c.quoteStart, quoteEnd: c.quoteEnd}]->(src)`,
    {
      rows: facts.commitments.map((c) => {
        const start = byId.get(c.source)!.text.indexOf(c.quote);
        return { ...c, quoteStart: start, quoteEnd: start + c.quote.length };
      }),
    },
  );

  for (const q of facts.quotes) {
    store.run(
      `CREATE (q:Quote {id: $id, at: $at, title: $title})
       WITH q
       UNWIND $lines AS l
       CREATE (q)-[:HAS_LINE {id: 'HAS-' + l.id}]->
              (:QuoteLine {id: l.id, n: l.n, text: l.text, changeKind: l.changeKind, hours: l.hours})`,
      { id: q.id, at: dt(q.at), title: q.title, lines: q.lines },
    );
  }

  store.checkpoint();
}

export function loadSource(dir: string) {
  return readSource(join(dir));
}
