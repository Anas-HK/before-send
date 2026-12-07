// Plain-language wording shared by the quote sheet and the evidence pane.
import type { Ev, Verdict } from "./api.ts";

export const SAY: Record<Verdict["recommendation"], string> = {
  CHARGE: "CHARGE",
  NO_CHARGE: "NO CHARGE",
  ASK: "ASK",
};

export function stampClass(rec: Verdict["recommendation"]): string {
  return rec === "CHARGE" ? "stamp stamp--charge" : rec === "NO_CHARGE" ? "stamp stamp--free" : "stamp stamp--ask";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-07-12T16:40:00Z" -> "12 Jul 2026" */
export function date(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function shortDate(iso: string): string {
  return date(iso).replace(/ \d{4}$/, "");
}

const KIND: Record<string, string> = {
  design_tweak: "design tweak",
  new_feature: "new feature",
  backend: "backend work",
  revision: "revision",
};
export const kind = (k: string) => KIND[k] ?? k;

/** One line under each quote line saying why, in the checker's voice. */
export function reason(v: Verdict): string {
  const e = v.committed.supporting[0];
  if (v.recommendation === "NO_CHARGE" && v.authorised.kind === "POLICY") return "Covered by a standing no-charge policy.";
  if (v.recommendation === "NO_CHARGE" && e) return `Promised free on ${shortDate(e.at)}: "${e.quote}"`;
  if (v.recommendation === "CHARGE" && v.committed.verdict === "PRICED" && e) {
    return `The client accepted a priced change on ${shortDate(e.at)}.`;
  }
  if (v.recommendation === "CHARGE" && e) {
    const a = v.authorised.approval;
    return `New work beyond what the client accepted ("${e.quote}")${
      a ? `. Price of ${a.currency} ${a.amount} approved on ${shortDate(a.at)}.` : "."
    }`;
  }
  return v.question ?? "";
}

/** Who said it, how, and when: "Sam Ortiz, email, sent 12 Jul 2026". */
export function provenance(e: Ev): string {
  if (e.source.status === "ACCEPTED") return `${e.source.channel.replace(/, accepted in (\S+)$/, "")}, accepted by ${e.source.speaker} in ${e.source.channel.match(/accepted in (\S+)$/)?.[1] ?? "a message"} on ${date(e.at)}`;
  const how =
    e.source.status === "SENT"
      ? `sent to the client on ${date(e.at)}`
      : e.source.status === "DRAFT"
        ? `draft written ${date(e.at)}, never sent`
        : e.source.status === "INTERNAL"
          ? `internal note, ${date(e.at)}`
          : `from the client, ${date(e.at)}`;
  // An internal note's channel is "internal": say it once.
  const channel = e.source.status === "INTERNAL" && e.source.channel === "internal" ? "" : `${e.source.channel}, `;
  return `${e.source.speaker}, ${channel}${how}`;
}

/** Why an outranked piece of evidence did not decide the line. */
export function whyOutranked(e: Ev): string {
  switch (e.authority) {
    case "INTERNAL":
      return "Internal notes never decide a line: the client never saw it.";
    case "AGENCY_DRAFT":
      return "This draft was never sent, so it promises nothing.";
    case "CLIENT_REQUEST":
      return "A client's claim is not an agreement.";
    default:
      return "Outranked by stronger evidence.";
  }
}

/** "Of 19 hours on this quote: 6 were promised free, 10 can be charged, 3 need an answer first." */
export function stakes(verdicts: Pick<Verdict, "recommendation" | "hours">[]): string {
  const sum = (rec: Verdict["recommendation"]) =>
    verdicts.filter((v) => v.recommendation === rec).reduce((total, v) => total + v.hours, 0);
  const total = verdicts.reduce((t, v) => t + v.hours, 0);
  const free = sum("NO_CHARGE");
  const charge = sum("CHARGE");
  const ask = sum("ASK");
  const parts = [
    free > 0 && `${free} ${free === 1 ? "was" : "were"} promised free`,
    charge > 0 && `${charge} can be charged`,
    ask > 0 && `${ask} ${ask === 1 ? "needs" : "need"} an answer first`,
  ].filter(Boolean);
  return `Of ${total} hours on this quote: ${parts.join(", ")}.`;
}
