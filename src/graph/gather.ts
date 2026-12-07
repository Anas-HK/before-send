// Gather the evidence about one deliverable as of a date: every commitment
// ABOUT it, the message or agreement clause it was quoted FROM, who said it,
// its authority, its conditions, and any price approval FOR the deliverable.
//
// Authority is derived at check time from the graph, and every link that
// confers authority is checked at its far end, not trusted for existing:
// - an agreement clause is CLIENT_ACCEPTED only while its document has an
//   ACCEPTED_IN link to a client's own message (status CLIENT, client side)
//   dated on or before the check date; an agreement whose SENT_IN message is
//   only a draft was never sent at all;
// - a price approval counts only if it was quoted from a client's own message;
// - a condition is met or ruled out only by a real message from the side that
//   can settle it (the client approves a quote; the agency delivers something);
//   drafts and internal notes never settle anything;
// - a promise whose own words state a condition stays conditional even when
//   no REQUIRES link records that condition.
import type { Store } from "./store.ts";
import { dt, iso } from "./time.ts";
import type { ApprovalIn, Authority, ConditionRef, Effect, Ev, PolicyIn, QuoteLineIn } from "../engine/types.ts";

export function authorityOf(status: string, side: string, accepted: boolean): Authority {
  if (accepted) return "CLIENT_ACCEPTED";
  if (status === "SENT" && side === "agency") return "AGENCY_SENT";
  if (status === "CLIENT" || side === "client") return "CLIENT_REQUEST";
  if (status === "DRAFT") return "AGENCY_DRAFT";
  return "INTERNAL";
}

/** The message status a party on each side uses when it really says something. */
const REAL_STATUS: Record<string, string> = { client: "CLIENT", agency: "SENT" };

function fromMessages(store: Store, deliverableId: string, asOf: string): Ev[] {
  return store
    .run(
      `MATCH (k:Commitment)-[ab:ABOUT]->(:Deliverable {id: $d})
       MATCH (k)-[f:FROM]->(m:Message)-[:BY]->(p:Party)
       WHERE m.at <= $asOf
       RETURN k.id AS id, k.effect AS effect, k.covers AS covers, k.forbids AS forbids, k.quote AS quote,
              k.conditionText AS conditionText,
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
        ...(r.conditionText ? { conditionText: r.conditionText as string } : {}),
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
       WHERE am.at <= $asOf AND am.status = 'CLIENT' AND acceptor.side = 'client'
       RETURN k.id AS id, k.effect AS effect, k.covers AS covers, k.forbids AS forbids, k.quote AS quote,
              k.conditionText AS conditionText,
              ab.id AS aboutLink, f.id AS fromLink, f.quoteStart AS qs, f.quoteEnd AS qe,
              cl.id AS clauseId, cl.label AS clauseLabel, cl.text AS text, doc.title AS docTitle,
              sent.at AS sentAt, sent.id AS sentMessage, sent.status AS sentStatus,
              sender.name AS senderName, sender.side AS senderSide,
              acc.id AS acceptLink, am.id AS acceptMessage, am.at AS acceptedAt, acceptor.name AS acceptorName`,
      { d: deliverableId, asOf: dt(asOf) },
    )
    .map((r) => {
      // An agreement the agency never actually sent cannot have been accepted.
      const reallySent = r.sentStatus === "SENT" && r.senderSide === "agency";
      const accepted = r.acceptLink != null && reallySent;
      const at = iso(accepted ? r.acceptedAt : r.sentAt);
      // Not accepted: the clause counts only as what its document's message was.
      const authority = authorityOf(r.sentStatus as string, r.senderSide as string, accepted);
      const where = `${r.clauseLabel as string} of "${r.docTitle as string}"`;
      const channel = accepted
        ? `${where}, accepted in ${r.acceptMessage as string}`
        : authority === "AGENCY_SENT"
          ? `${where}, sent but not accepted`
          : `${where}, drafted in ${r.sentMessage as string} but never sent`;
      return {
        commitmentId: r.id as string,
        effect: r.effect as Effect,
        authority,
        covers: r.covers as string[],
        forbids: (r.forbids as string[] | null) ?? [],
        ...(r.conditionText ? { conditionText: r.conditionText as string } : {}),
        at,
        quote: r.quote as string,
        source: {
          messageId: `${r.clauseId as string}`,
          at,
          channel,
          status: accepted ? "ACCEPTED" : (r.sentStatus as string),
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

function conditionsFor(store: Store, evidence: Ev[], asOf: string): Map<string, ConditionRef[]> {
  const out = new Map<string, ConditionRef[]>();
  const ids = evidence.map((e) => e.commitmentId);
  if (ids.length === 0) return out;
  const linked = store.run(
    `MATCH (k:Commitment)-[rq:REQUIRES]->(c:Condition)
     WHERE k.id IN $ids
     RETURN k.id AS k, c.id AS id, c.label AS label, c.by AS by, rq.id AS link`,
    { ids },
  );
  const settled = store.run(
    `MATCH (c:Condition)-[s:SATISFIED_BY|FAILED_BY]->(m:Message)-[:BY]->(p:Party)
     WHERE c.id IN $cids AND m.at <= $asOf
     RETURN c.id AS id, type(s) AS outcome, s.id AS link, m.id AS message, m.status AS status, p.side AS side`,
    { cids: [...new Set(linked.map((r) => r.id as string))], asOf: dt(asOf) },
  );
  for (const r of linked) {
    const by = r.by as string;
    // Only a real message from the side that can settle the condition counts.
    const valid = settled.filter((s) => s.id === r.id && s.side === by && s.status === REAL_STATUS[by]);
    const failedBy = valid.find((s) => s.outcome === "FAILED_BY");
    const satisfiedBy = valid.find((s) => s.outcome === "SATISFIED_BY");
    const settledBy = failedBy ?? satisfiedBy;
    const list = out.get(r.k as string) ?? [];
    list.push({
      id: r.id as string,
      label: r.label as string,
      linkId: r.link as string,
      state: failedBy ? "failed" : satisfiedBy ? "satisfied" : "pending",
      ...(settledBy ? { settled: { linkId: settledBy.link as string, messageId: settledBy.message as string } } : {}),
    });
    out.set(r.k as string, list);
  }
  // A promise whose words state a condition never becomes unconditional just
  // because the link recording that condition is missing.
  for (const e of evidence) {
    if (e.conditionText && !out.has(e.commitmentId)) {
      out.set(e.commitmentId, [
        { id: `${e.commitmentId}-UNLINKED`, label: e.conditionText, linkId: "", state: "pending", unlinked: true },
      ]);
    }
  }
  return out;
}

function approvalsFor(store: Store, deliverableId: string, line: QuoteLineIn, asOf: string): ApprovalIn[] {
  return store
    .run(
      `MATCH (pa:PriceApproval)-[fr:FOR]->(:Deliverable {id: $d})
       MATCH (pa)-[:FROM]->(m:Message)-[:BY]->(p:Party)
       WHERE m.at <= $asOf AND $kind IN pa.covers AND m.status = 'CLIENT' AND p.side = 'client'
       RETURN pa.id AS id, pa.work AS work, pa.amount AS amount, pa.currency AS currency, pa.quote AS quote,
              fr.id AS link, m.id AS messageId, m.at AS at, p.name AS speaker`,
      { d: deliverableId, asOf: dt(asOf), kind: line.changeKind },
    )
    .map((r) => ({
      id: r.id as string,
      state: "approved" as const,
      work: (r.work as string | null) ?? "",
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
  const conds = conditionsFor(store, evidence, asOf);
  for (const e of evidence) e.conditions = conds.get(e.commitmentId) ?? [];
  return { evidence, policies: [], approvals: approvalsFor(store, deliverableId, line, asOf) };
}
