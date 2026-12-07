// Where a question stands: the replies that followed the message a line's
// answer rests on, through REPLY_TO links of any length, up to the check date.
// It is context for the person who has to ask, not evidence: the decision
// rules never read it.
import type { Store } from "../graph/store.ts";
import { dt, iso } from "../graph/time.ts";
import type { ThreadMessage, Verdict, WhereItStands } from "./types.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (at: string) => {
  const [y, m, d] = at.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export function repliesAfter(store: Store, messageId: string, asOf: string): ThreadMessage[] {
  return store
    .run(
      `MATCH (:Message {id: $id})<-[:REPLY_TO*1..20]-(m:Message)-[:BY]->(p:Party)
       WHERE m.at <= $asOf
       RETURN DISTINCT m.id AS id, m.at AS at, m.status AS status, m.text AS text, p.name AS speaker, p.side AS side
       ORDER BY at, id`,
      { id: messageId, asOf: dt(asOf) },
    )
    .map((r) => ({
      id: r.id as string,
      at: iso(r.at),
      status: r.status as string,
      text: r.text as string,
      speaker: r.speaker as string,
      side: r.side as "client" | "agency",
    }));
}

/**
 * For a line whose answer is ASK: the replies after the latest message its
 * evidence was quoted from, and one sentence on who has the next move.
 */
export function whereItStands(store: Store, v: Verdict, asOf: string): WhereItStands | null {
  if (v.recommendation !== "ASK") return null;
  // Latest evidence first. A clause is not a message, so it has no replies.
  const sources = [...v.committed.supporting, ...v.committed.conflicting].sort((a, b) => b.at.localeCompare(a.at));
  for (const e of sources) {
    // What the two sides actually said to each other: no drafts, no internal notes.
    const messages = repliesAfter(store, e.source.messageId, asOf).filter((m) => m.status === "SENT" || m.status === "CLIENT");
    if (messages.length === 0) continue;
    const last = messages[messages.length - 1]!;
    const summary =
      last.side === "agency"
        ? `${last.speaker} wrote last, on ${longDate(last.at)}; no reply from the client yet.`
        : `The client wrote last: ${last.speaker}, on ${longDate(last.at)}.`;
    return { after: e.source.messageId, messages, summary };
  }
  return null;
}
