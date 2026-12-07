// Gather the evidence about one deliverable as of a date: every commitment
// ABOUT it, the message or agreement clause it was quoted FROM, who said it,
// its authority, its conditions, and any price approval FOR the deliverable.
//
// Authority is derived at check time from the graph: an agreement clause is
// CLIENT_ACCEPTED only while its document has an ACCEPTED_IN link to a message
// dated on or before the check date. Remove that link and the same clause is
// merely something the agency sent.
import type { Store } from "./db.ts";
import { dt, iso } from "./time.ts";
import type { ApprovalIn, Authority, ConditionRef, Effect, Ev, PolicyIn, QuoteLineIn } from "../engine/types.ts";

export function authorityOf(status: string, side: string, accepted: boolean): Authority {
  if (accepted) return "CLIENT_ACCEPTED";
  if (status === "SENT" && side === "agency") return "AGENCY_SENT";
  if (status === "CLIENT" || side === "client") return "CLIENT_REQUEST";
  if (status === "DRAFT") return "AGENCY_DRAFT";
  return "INTERNAL";
}

function fromMessages(store: Store, deliverableId: string, asOf: string): Ev[] {
  return store
    .run(
      `MATCH (k:Commitment)-[ab:ABOUT]->(:Deliverable {id: $d})
       MATCH (k)-[f:FROM]->(m:Message)-[:BY]->(p:Party)
       WHERE m.at <= $asOf
       RETURN k.id AS id, k.effect AS effect, k.covers AS covers, k.forbids AS forbids, k.quote AS quote,
              ab.id AS aboutLink, f.id AS fromLink, f.quoteStart AS qs, f.quoteEnd AS qe,
              m.id AS messageId, m.at AS at, m.channel AS channel, m.status AS status,
              m.text AS text, p.name AS speaker, p.side AS side`,
      { d: deliverableId, asOf: dt(asOf) },
    )
    .map((r) => {
      const at = iso(r.at);
      return {
        commitmentId: r.id as string,
        effect: r.effect as Effect,
        authority: authorityOf(r.status as string, r.side as string, false),
        covers: r.covers as string[],
        forbids: (r.forbids as string[] | null) ?? [],
        at,
        quote: r.quote as string,
        source: {
          messageId: r.messageId as string,
          at,
          channel: r.channel as string,
          status: r.status as string,
          speaker: r.speaker as string,
          side: r.side as "client" | "agency",
          text: r.text as string,
          quoteStart: Number(r.qs),
          quoteEnd: Number(r.qe),
        },
        links: { about: r.aboutLink as string, from: r.fromLink as string },
        conditions: [],
      };
    });
}

function fromClauses(store: Store, deliverableId: string, asOf: string): Ev[] {
  return store
    .run(
      `MATCH (k:Commitment)-[ab:ABOUT]->(:Deliverable {id: $d})
       MATCH (k)-[f:FROM]->(cl:Clause)-[:PART_OF]->(doc:Document)-[:SENT_IN]->(sent:Message)-[:BY]->(sender:Party)
       WHERE sent.at <= $asOf
       OPTIONAL MATCH (doc)-[acc:ACCEPTED_IN]->(am:Message)-[:BY]->(acceptor:Party)
       WHERE am.at <= $asOf
       RETURN k.id AS id, k.effect AS effect, k.covers AS covers, k.forbids AS forbids, k.quote AS quote,
              ab.id AS aboutLink, f.id AS fromLink, f.quoteStart AS qs, f.quoteEnd AS qe,
              cl.id AS clauseId, cl.label AS clauseLabel, cl.text AS text, doc.title AS docTitle,
              sent.at AS sentAt, sender.name AS senderName,
              acc.id AS acceptLink, am.id AS acceptMessage, am.at AS acceptedAt, acceptor.name AS acceptorName`,
      { d: deliverableId, asOf: dt(asOf) },
    )
    .map((r) => {
      const accepted = r.acceptLink != null;
      const at = iso(accepted ? r.acceptedAt : r.sentAt);
      return {
        commitmentId: r.id as string,
        effect: r.effect as Effect,
        authority: authorityOf("SENT", "agency", accepted),
        covers: r.covers as string[],
        forbids: (r.forbids as string[] | null) ?? [],
        at,
        quote: r.quote as string,
        source: {
          messageId: `${r.clauseId as string}`,
          at,
          channel: accepted
            ? `${r.clauseLabel as string} of "${r.docTitle as string}", accepted in ${r.acceptMessage as string}`
            : `${r.clauseLabel as string} of "${r.docTitle as string}", sent but not accepted`,
          status: accepted ? "ACCEPTED" : "SENT",
          speaker: accepted ? (r.acceptorName as string) : (r.senderName as string),
          side: accepted ? "client" : "agency",
          text: r.text as string,
          quoteStart: Number(r.qs),
          quoteEnd: Number(r.qe),
        },
        links: {
          about: r.aboutLink as string,
          from: r.fromLink as string,
          ...(accepted ? { accepted: r.acceptLink as string } : {}),
        },
        conditions: [],
      };
    });
}

function conditionsFor(store: Store, ids: string[], asOf: string): Map<string, ConditionRef[]> {
  const out = new Map<string, ConditionRef[]>();
  if (ids.length === 0) return out;
  const rows = store.run(
    `MATCH (k:Commitment)-[rq:REQUIRES]->(c:Condition)
     WHERE k.id IN $ids
     OPTIONAL MATCH (c)-[s:SATISFIED_BY]->(sm:Message) WHERE sm.at <= $asOf
     OPTIONAL MATCH (c)-[fl:FAILED_BY]->(fm:Message) WHERE fm.at <= $asOf
     RETURN k.id AS k, c.id AS id, c.label AS label, rq.id AS link,
            count(s) > 0 AS satisfied, count(fl) > 0 AS failed`,
    { ids, asOf: dt(asOf) },
  );
  for (const r of rows) {
    const list = out.get(r.k as string) ?? [];
    list.push({
      id: r.id as string,
      label: r.label as string,
      linkId: r.link as string,
      state: r.failed ? "failed" : r.satisfied ? "satisfied" : "pending",
    });
    out.set(r.k as string, list);
  }
  return out;
}

function approvalsFor(store: Store, deliverableId: string, line: QuoteLineIn, asOf: string): ApprovalIn[] {
  return store
    .run(
      `MATCH (pa:PriceApproval)-[fr:FOR]->(:Deliverable {id: $d})
       MATCH (pa)-[:FROM]->(m:Message)-[:BY]->(p:Party)
       WHERE m.at <= $asOf AND $kind IN pa.covers
       RETURN pa.id AS id, pa.amount AS amount, pa.currency AS currency, pa.quote AS quote,
              fr.id AS link, m.id AS messageId, m.at AS at, p.name AS speaker`,
      { d: deliverableId, asOf: dt(asOf), kind: line.changeKind },
    )
    .map((r) => ({
      id: r.id as string,
      state: "approved" as const,
      amount: Number(r.amount),
      currency: r.currency as string,
      at: iso(r.at),
      linkId: r.link as string,
      quote: r.quote as string,
      messageId: r.messageId as string,
      speaker: r.speaker as string,
    }));
}

export function gatherEvidence(
  store: Store,
  deliverableId: string,
  line: QuoteLineIn,
  asOf: string,
): { evidence: Ev[]; policies: PolicyIn[]; approvals: ApprovalIn[] } {
  const evidence = [...fromMessages(store, deliverableId, asOf), ...fromClauses(store, deliverableId, asOf)].sort(
    (a, b) => a.at.localeCompare(b.at),
  );
  const conds = conditionsFor(store, evidence.map((e) => e.commitmentId), asOf);
  for (const e of evidence) e.conditions = conds.get(e.commitmentId) ?? [];
  return { evidence, policies: [], approvals: approvalsFor(store, deliverableId, line, asOf) };
}
