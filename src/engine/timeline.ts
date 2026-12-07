// How each line's answer formed: the real checker, run "as of" every moment a
// fact took effect. The facts are the dated links the checker filters on: a
// name coming into use, a promise or exclusion being said, an agreement sent
// or accepted, a condition settled, a price approved.
//
// A fact is kept when it changes a line of the quote (its answer, its question
// or its evidence), or when it is about an item a line of the quote names.
// Facts after the quote's date are left out: the quote is checked as of then.
import type { Store } from "../graph/store.ts";
import { iso } from "../graph/time.ts";
import { checkLine, loadQuote } from "./check.ts";
import type { Change, Fact, LineState, Step, Timeline, TimelineEvent, Verdict } from "./types.ts";

export type { Change, Fact, FactKind, LineState, Step, Timeline, TimelineEvent } from "./types.ts";

const str = (v: unknown) => v as string;

function said(status: string, side: string, speaker: string, quote: string): string {
  if (status === "SENT" && side === "agency") return `${speaker} tells the client: "${quote}"`;
  if (status === "CLIENT" && side === "client") return `${speaker} (client) writes: "${quote}"`;
  if (status === "DRAFT") return `${speaker} drafts but never sends: "${quote}"`;
  return `Internal note by ${speaker}: "${quote}"`;
}

export function projectFacts(store: Store): Fact[] {
  const facts: Fact[] = [];
  for (const r of store.run(
    `MATCH (a:Alias)-[n:NAMES]->(d:Deliverable)
     OPTIONAL MATCH (a)-[:FROM]->(m:Message)
     RETURN n.validFrom AS at, a.text AS text, d.id AS item, d.name AS name, m.id AS source`,
  )) {
    const same = str(r.text).toLowerCase() === str(r.name).toLowerCase();
    facts.push({
      kind: "name",
      at: iso(r.at),
      source: str(r.source ?? ""),
      label: same ? `${str(r.name)} is first named` : `"${str(r.text)}" becomes a name for ${str(r.name)}`,
      items: [str(r.item)],
    });
  }
  for (const r of store.run(
    `MATCH (k:Commitment)-[:FROM]->(m:Message)-[:BY]->(p:Party)
     MATCH (k)-[:ABOUT]->(d:Deliverable)
     RETURN m.at AS at, m.id AS source, m.status AS status, p.side AS side, p.name AS speaker,
            k.quote AS quote, collect(d.id) AS items`,
  )) {
    facts.push({
      kind: "commitment",
      at: iso(r.at),
      source: str(r.source),
      label: said(str(r.status), str(r.side), str(r.speaker), str(r.quote)),
      items: r.items as string[],
    });
  }
  const agreementItems = (docId: string) =>
    store
      .run(
        `MATCH (:Document {id: $doc})<-[:PART_OF]-(:Clause)<-[:FROM]-(:Commitment)-[:ABOUT]->(d:Deliverable)
         RETURN DISTINCT d.id AS item`,
        { doc: docId },
      )
      .map((x) => str(x.item));
  for (const r of store.run(
    `MATCH (doc:Document)-[:SENT_IN]->(m:Message)-[:BY]->(p:Party)
     RETURN doc.id AS doc, doc.title AS title, m.at AS at, m.id AS source, m.status AS status, p.name AS speaker`,
  )) {
    facts.push({
      kind: "agreement-sent",
      at: iso(r.at),
      source: str(r.source),
      label:
        r.status === "SENT"
          ? `${str(r.speaker)} sends the client "${str(r.title)}"`
          : `${str(r.speaker)} drafts "${str(r.title)}" but never sends it`,
      items: agreementItems(str(r.doc)),
    });
  }
  for (const r of store.run(
    `MATCH (doc:Document)-[:ACCEPTED_IN]->(m:Message)-[:BY]->(p:Party)
     RETURN doc.id AS doc, doc.title AS title, m.at AS at, m.id AS source, p.side AS side, p.name AS speaker`,
  )) {
    facts.push({
      kind: "accepted",
      at: iso(r.at),
      source: str(r.source),
      label:
        r.side === "client"
          ? `${str(r.speaker)} (client) accepts "${str(r.title)}"`
          : `${str(r.speaker)} (agency) records "${str(r.title)}" as accepted`,
      items: agreementItems(str(r.doc)),
    });
  }
  for (const r of store.run(
    `MATCH (c:Condition)-[s:SATISFIED_BY|FAILED_BY]->(m:Message)-[:BY]->(p:Party)
     OPTIONAL MATCH (c)<-[:REQUIRES]-(:Commitment)-[:ABOUT]->(d:Deliverable)
     RETURN c.label AS label, type(s) AS outcome, m.at AS at, m.id AS source, p.name AS speaker,
            collect(DISTINCT d.id) AS items`,
  )) {
    facts.push({
      kind: "condition",
      at: iso(r.at),
      source: str(r.source),
      label: `${r.outcome === "SATISFIED_BY" ? "Condition met" : "Condition ruled out"}: ${str(r.label)} (${str(r.speaker)})`,
      items: r.items as string[],
    });
  }
  for (const r of store.run(
    `MATCH (pa:PriceApproval)-[:FOR]->(d:Deliverable)
     MATCH (pa)-[:FROM]->(m:Message)-[:BY]->(p:Party)
     RETURN pa.amount AS amount, pa.currency AS currency, pa.quote AS quote, d.id AS item, d.name AS name,
            m.at AS at, m.id AS source, p.name AS speaker, p.side AS side`,
  )) {
    const who = r.side === "client" ? `${str(r.speaker)} (client)` : `${str(r.speaker)} (agency)`;
    facts.push({
      kind: "approval",
      at: iso(r.at),
      source: str(r.source),
      label: `${who} approves ${str(r.currency)} ${String(r.amount)} for ${str(r.name)}: "${str(r.quote)}"`,
      items: [str(r.item)],
    });
  }
  return facts.sort((a, b) => a.at.localeCompare(b.at) || a.label.localeCompare(b.label));
}

/** Everything that can change a line's answer, so two equal keys mean "nothing changed". */
function stateKey(v: Verdict): string {
  const r = v.resolution;
  return JSON.stringify([
    v.recommendation,
    v.question ?? null,
    r.kind,
    r.kind === "one" ? r.deliverableId : null,
    v.committed.supporting.map((e) => e.commitmentId),
    v.committed.conflicting.map((e) => e.commitmentId),
    v.committed.overridden.map((e) => e.commitmentId),
    v.authorised.approval?.id ?? null,
  ]);
}

const lineState = (v: Verdict): LineState => ({
  n: v.n,
  recommendation: v.recommendation,
  ...(v.question ? { question: v.question } : {}),
});

function secondBefore(at: string): string {
  return new Date(Date.parse(at) - 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function quoteTimeline(store: Store, quoteId: string): Timeline {
  const q = loadQuote(store, quoteId);
  const checkAll = (asOf: string) => q.lines.map((l) => checkLine(store, l, asOf));

  // Items the quote's lines are about, on the quote's own date: a fact about
  // one of them belongs in the story even when it changes nothing yet.
  const items = new Set<string>();
  for (const v of checkAll(q.at)) {
    if (v.resolution.kind === "one") items.add(v.resolution.deliverableId);
    else for (const c of v.resolution.candidates) items.add(c.deliverableId);
  }

  const byMoment = new Map<string, Fact[]>();
  for (const f of projectFacts(store)) {
    if (f.at > q.at) continue;
    byMoment.set(f.at, [...(byMoment.get(f.at) ?? []), f]);
  }
  const moments = [...byMoment.keys()].sort();

  const startAt = moments.length > 0 ? secondBefore(moments[0]!) : q.at;
  let prev = checkAll(startAt);
  const start: Step = { asOf: startAt, verdicts: prev.map(lineState) };

  const events: TimelineEvent[] = [];
  for (const at of moments) {
    const now = checkAll(at);
    const changes: Change[] = now
      .map((v, i) => ({ v, before: prev[i]! }))
      .filter(({ v, before }) => stateKey(v) !== stateKey(before))
      .map(({ v, before }) => ({ n: v.n, from: before.recommendation, to: v.recommendation }));
    const facts = byMoment.get(at)!;
    if (changes.length > 0 || facts.some((f) => f.items.some((i) => items.has(i)))) {
      events.push({ at, facts, verdicts: now.map(lineState), changes });
    }
    prev = now;
  }
  return { quoteId, quoteAt: q.at, start, events };
}
