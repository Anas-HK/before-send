// Gather the evidence about one deliverable as of a date: every commitment
// ABOUT it, the message it was quoted FROM, who said it, and its authority.
import type { Store } from "./db.ts";
import { dt, iso } from "./time.ts";
import type { ApprovalIn, Authority, Effect, Ev, PolicyIn } from "../engine/types.ts";

export function authorityOf(status: string, side: string, accepted: boolean): Authority {
  if (accepted) return "CLIENT_ACCEPTED";
  if (status === "SENT" && side === "agency") return "AGENCY_SENT";
  if (status === "CLIENT" || side === "client") return "CLIENT_REQUEST";
  if (status === "DRAFT") return "AGENCY_DRAFT";
  return "INTERNAL";
}

export function gatherEvidence(
  store: Store,
  deliverableId: string,
  asOf: string,
): { evidence: Ev[]; policies: PolicyIn[]; approvals: ApprovalIn[] } {
  const rows = store.run(
    `MATCH (k:Commitment)-[ab:ABOUT]->(d:Deliverable {id: $d})
     MATCH (k)-[f:FROM]->(m:Message)-[:BY]->(p:Party)
     WHERE m.at <= $asOf
     RETURN k.id AS id, k.effect AS effect, k.covers AS covers, k.quote AS quote,
            ab.id AS aboutLink, f.id AS fromLink, f.quoteStart AS qs, f.quoteEnd AS qe,
            m.id AS messageId, m.at AS at, m.channel AS channel, m.status AS status,
            m.text AS text, p.name AS speaker, p.side AS side
     ORDER BY at`,
    { d: deliverableId, asOf: dt(asOf) },
  );
  const evidence: Ev[] = rows.map((r) => {
    const at = iso(r.at);
    return {
      commitmentId: r.id as string,
      effect: r.effect as Effect,
      authority: authorityOf(r.status as string, r.side as string, false),
      covers: r.covers as string[],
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
  return { evidence, policies: [], approvals: [] };
}
