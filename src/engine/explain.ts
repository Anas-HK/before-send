// One plain sentence on why removing a link changed (or did not change) a
// line's answer, built from the two verdicts.
import { day } from "../graph/time.ts";
import type { Verdict } from "./types.ts";

const SAY: Record<Verdict["recommendation"], string> = {
  CHARGE: "CHARGE",
  NO_CHARGE: "NO CHARGE",
  ASK: "ASK",
};

export interface LinkInfo {
  id: string;
  type: string;
  label: string;
}

export function explainChange(before: Verdict, after: Verdict, link: LinkInfo): string {
  const change = `${SAY[before.recommendation]} becomes ${SAY[after.recommendation]}`;
  if (before.recommendation === after.recommendation) {
    return `Removing the link (${link.label}) does not change the answer: still ${SAY[after.recommendation]}.`;
  }

  if (before.resolution.kind === "one" && after.resolution.kind !== "one") {
    const item = before.resolution.deliverableName;
    const lost = before.committed.supporting[0];
    const phrase =
      after.resolution.kind === "unlinked" ? `"${after.resolution.phrase}"` : `"${before.text}"`;
    const promise = lost
      ? `, so the ${day(lost.at)} ${lost.source.status === "SENT" ? "sent " : ""}message "${lost.quote}" no longer applies to this line`
      : "";
    return (
      `${change}. Without this link, ${phrase} no longer leads to ${item}${promise}. ` +
      `Missing evidence is never a reason to charge, so the checker asks: ${after.question ?? "which item is this?"}`
    );
  }

  const lostSupport = before.committed.supporting.filter(
    (e) => !after.committed.supporting.some((x) => x.commitmentId === e.commitmentId),
  );
  if (lostSupport.length) {
    const e = lostSupport[0]!;
    return (
      `${change}. Without this link, the ${day(e.at)} message "${e.quote}" no longer counts as evidence for this line` +
      (after.question ? `, so the checker asks: ${after.question}` : ".")
    );
  }

  return `${change}. Rules before: ${before.rulesFired.join(", ")}. Rules after: ${after.rulesFired.join(", ")}.`;
}
