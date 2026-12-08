// One plain sentence on why removing a link changed (or did not change) a
// line's answer, built from the two verdicts and the kind of link removed.
import type { Verdict } from "./types.ts";
import { describeSource } from "./decide.ts";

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

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The same commitment in a verdict, wherever the verdict placed it. */
function sameCommitment(v: Verdict, commitmentId: string) {
  const c = v.committed;
  return [...c.supporting, ...c.conflicting, ...c.overridden, ...c.outOfScope].find((e) => e.commitmentId === commitmentId);
}

function then(after: Verdict): string {
  if (after.question) return ` The checker now asks: ${after.question}`;
  return ` The answer is now ${SAY[after.recommendation]}.`;
}

export function explainChange(before: Verdict, after: Verdict, link: LinkInfo): string {
  if (before.recommendation === after.recommendation) {
    if (link.type === "REQUIRES") {
      const stated = after.committed.supporting.flatMap((e) => e.conditions).find((c) => c.unlinked);
      if (stated) {
        return (
          `Removing this link does not change the answer: still ${SAY[after.recommendation]}. Nothing records any more ` +
          `whether the condition is met, but the promise's own words still state it ("${stated.label}"), so the ` +
          `checker will not treat the work as free.` +
          then(after)
        );
      }
    }
    const why =
      before.resolution.kind === "one" && after.resolution.kind === "one" && link.type === "NAMES"
        ? ` Another name still leads to ${after.resolution.deliverableName}.`
        : after.question && after.question !== before.question
          ? ` The question changes:${then(after).replace(" The checker now asks:", "")}`
          : "";
    return `Removing this link (${link.label}) does not change the answer: still ${SAY[after.recommendation]}.${why}`;
  }
  const change = `${SAY[before.recommendation]} becomes ${SAY[after.recommendation]}.`;

  if (link.type === "NAMES" && before.resolution.kind === "one" && after.resolution.kind !== "one") {
    const item = before.resolution.deliverableName;
    const phrase = after.resolution.kind === "unlinked" ? `"${after.resolution.phrase}"` : `"${before.text}"`;
    const lost = before.committed.supporting[0];
    const consequence = lost ? `, so ${describeSource(lost)} "${lost.quote}" no longer applies to this line` : "";
    return (
      `${change} Without this link, ${phrase} no longer leads to ${item}${consequence}. ` +
      `Missing evidence is never a reason to charge.` +
      then(after)
    );
  }

  if (link.type === "ACCEPTED_IN") {
    const clause = before.committed.supporting.find((e) => e.links.accepted === link.id);
    if (clause) {
      return (
        `${change} Without this link, the client never accepted the agreement, so ${describeSource(clause)} ` +
        `"${clause.quote}" is only something the agency sent. A limit the client did not accept cannot make this paid new work.` +
        then(after)
      );
    }
  }

  if (link.type === "FOR" && before.authorised.approval?.linkId === link.id) {
    return (
      `${change} Without this link, the client's approval "${before.authorised.approval.quote}" no longer applies ` +
      `to this item, so there is no approved price. New work is never charged without one.` +
      then(after)
    );
  }

  // The approval still exists but no longer traces to the client's own
  // message (its source or its author was the link removed).
  if (before.authorised.approval && !after.authorised.approval) {
    return (
      `${change} Without this link, the approval "${before.authorised.approval.quote}" can no longer be traced to ` +
      `the client's own message, so there is no approved price. New work is never charged without one.` +
      then(after)
    );
  }

  if (link.type === "SATISFIED_BY" || link.type === "FAILED_BY") {
    const promise = [...before.committed.supporting, ...before.committed.conflicting, ...before.committed.overridden].find(
      (e) => e.conditions.some((c) => c.settled?.linkId === link.id),
    );
    const condition = promise?.conditions.find((c) => c.settled?.linkId === link.id);
    if (promise && condition) {
      return (
        `${change} Without this link, nothing in the history records that ${condition.label}, so ` +
        `${describeSource(promise)} "${promise.quote}" holds only once that happens.` +
        then(after)
      );
    }
  }

  if (link.type === "REQUIRES") {
    const promise = before.committed.supporting.find((e) => e.conditions.some((c) => c.linkId === link.id));
    const condition = promise?.conditions.find((c) => c.linkId === link.id);
    if (promise && condition) {
      // The promise's own words may still state the condition: then it stays
      // conditional, and nothing records any more whether it was met.
      const stated = sameCommitment(after, promise.commitmentId)?.conditions.find((c) => c.unlinked);
      if (stated) {
        return (
          `${change} Without this link, nothing records the condition (${condition.label}) or the message that met it. ` +
          `${capitalise(describeSource(promise))} still says "${stated.label}", so the checker cannot treat the promise ` +
          `as unconditional, and nothing now shows the condition was met.` +
          then(after)
        );
      }
      return (
        `${change} Without this link, ${describeSource(promise)} "${promise.quote}" no longer depends on whether ` +
        `${condition.label}, so it binds as an unconditional promise.` +
        then(after)
      );
    }
  }

  // The message that settled a condition lost its author: a condition counts
  // as met (or ruled out) only through a real message from the side that can
  // confirm it, so an unattributed message settles nothing.
  if (link.type === "BY") {
    for (const promise of before.committed.supporting) {
      for (const c of promise.conditions) {
        if (!c.settled) continue;
        const now = sameCommitment(after, promise.commitmentId)?.conditions.find((x) => x.id === c.id);
        if (now?.settled) continue;
        return (
          `${change} Without this link, nothing shows who wrote ${c.settled.messageId}, so it no longer shows that ` +
          `${c.label}: a condition counts as met only through a real message from the side that can confirm it. ` +
          `${capitalise(describeSource(promise))} "${promise.quote}" holds only once that is shown.` +
          then(after)
        );
      }
    }
  }

  const lostSupport = before.committed.supporting.filter(
    (e) => !after.committed.supporting.some((x) => x.commitmentId === e.commitmentId),
  );
  if (lostSupport.length) {
    const e = lostSupport[0]!;
    return `${change} Without this link, ${describeSource(e)} "${e.quote}" no longer counts as evidence for this line.` + then(after);
  }

  return `${change} Rules before: ${before.rulesFired.join(", ")}. Rules after: ${after.rulesFired.join(", ")}.`;
}
