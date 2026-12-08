// The decision pipeline. Pure: no store access, every rule recorded in
// rulesFired. Order (from the design): resolve -> filter (time, applicability,
// conditions, supersession) -> decision table (first match wins) ->
// authorisation -> recommendation.
//
// The one rule that never bends: CHARGE only for PRICED or NEW_WORK_AFFIRMED,
// with an approved price that fits the line (the work the client named, at
// the price the client approved), and status FOUND. Missing evidence is never
// a reason to charge.
import { day } from "../graph/time.ts";
import { approvalMisfit } from "./text.ts";
import {
  AUTHORITY_RANK,
  type ApprovalMisfit,
  type AuthorisedKind,
  type CommittedVerdict,
  type DecisiveLink,
  type EvidenceBundle,
  type Ev,
  type Verdict,
} from "./types.ts";

const FREE: ReadonlySet<string> = new Set(["NO_CHARGE", "INCLUDED"]);
const LIMITING: ReadonlySet<string> = new Set(["EXCLUDED", "LIMIT"]);
const BINDING: ReadonlySet<string> = new Set(["CLIENT_ACCEPTED", "AGENCY_SENT"]);

function byRankThenDate(a: Ev, b: Ev): number {
  return AUTHORITY_RANK[b.authority] - AUTHORITY_RANK[a.authority] || b.at.localeCompare(a.at);
}

/** "the 2026-07-12 message" or "Clause 4 of "Service agreement, phase one"" */
export function describeSource(e: Ev): string {
  const clause = /^(Clause \S+ of "[^"]+")/.exec(e.source.channel);
  return clause ? clause[1]! : `the ${day(e.at)} message`;
}

function quoted(text: string): string {
  return `"${text}"`;
}

export function decide(b: EvidenceBundle): Verdict {
  const { line, resolution } = b;
  const rules: string[] = [];
  const base = {
    lineId: line.id,
    n: line.n,
    text: line.text,
    changeKind: line.changeKind,
    hours: line.hours,
    resolution,
  };

  // Step 1: the line must resolve to exactly one deliverable.
  if (resolution.kind !== "one") {
    let question: string;
    const names = resolution.candidates.map((c) => c.deliverableName);
    if (resolution.kind === "several") {
      rules.push("R1-several-tasks");
      const parts = resolution.tasks.map(
        (t) => `${quoted(t.text)} (${t.item ?? "no item in the project history"})`,
      );
      question = `This line holds more than one piece of work: ${parts.join(" and ")}. Split it into separate lines, so each is checked on its own?`;
    } else if (resolution.kind === "unlinked") {
      rules.push("R1-unlinked-name");
      question = names[0]
        ? `Is ${quoted(resolution.phrase)} the same item as ${names[0]}?`
        : `Which deliverable is ${quoted(resolution.phrase)}?`;
    } else if (resolution.kind === "ambiguous") {
      rules.push("R1-ambiguous");
      question = `Does ${quoted(line.text)} mean ${names.join(" or ")}?`;
    } else {
      rules.push("R1-no-match");
      question = names.length
        ? `Which deliverable does ${quoted(line.text)} refer to? Closest: ${names.join(", ")}.`
        : `Which deliverable does ${quoted(line.text)} refer to? Nothing in the project history names it.`;
    }
    return {
      ...base,
      status: "UNRESOLVED",
      recommendation: "ASK",
      committed: { verdict: "NONE_FOUND", supporting: [], conflicting: [], overridden: [], outOfScope: [] },
      authorised: { kind: "OWNER_RULING_NEEDED" },
      question,
      rulesFired: rules,
      decisiveLinks: resolution.candidates.map((c) => ({
        id: c.linkId,
        type: "NAMES",
        label: `${quoted(c.viaAlias)} names ${c.deliverableName}`,
      })),
    };
  }
  rules.push("R1-resolved");

  // Step 2: filters, in order, before any ranking.
  let ev = b.evidence.filter((e) => e.at <= b.asOf);
  if (ev.length < b.evidence.length) rules.push("F1-time");

  const outOfScope = ev.filter((e) => !e.covers.includes(line.changeKind));
  ev = ev.filter((e) => e.covers.includes(line.changeKind));
  if (outOfScope.length) rules.push("F2-applicability");

  const failed = ev.filter((e) => e.conditions.some((c) => c.state === "failed"));
  ev = ev.filter((e) => !failed.includes(e));
  if (failed.length) rules.push("F3-condition-failed");

  const superseded = ev.filter((e) => e.supersededAt !== undefined && e.supersededAt <= b.asOf);
  ev = ev.filter((e) => !superseded.includes(e));
  if (superseded.length) rules.push("F4-superseded");

  // Computed after supersession: a replaced promise cannot come back as a condition.
  const conditional = ev.filter((e) => e.conditions.some((c) => c.state === "pending"));

  const unconditional = ev.filter((e) => !conditional.includes(e));
  const binding = unconditional.filter((e) => BINDING.has(e.authority));
  const freeBinding = binding.filter((e) => FREE.has(e.effect)).sort(byRankThenDate);
  const pricedAccepted = binding
    .filter((e) => e.effect === "PRICED" && e.authority === "CLIENT_ACCEPTED")
    .sort(byRankThenDate);
  const limitAccepted = binding
    .filter((e) => LIMITING.has(e.effect) && e.authority === "CLIENT_ACCEPTED")
    .sort(byRankThenDate);
  const chargeBinding = binding.filter((e) => e.effect === "PRICED" || e.effect === "CHARGE_INTENT");

  // Step 3: decision table, first match wins.
  let verdict: CommittedVerdict;
  let status: Verdict["status"];
  let supporting: Ev[] = [];
  let conflicting: Ev[] = [];
  let overridden: Ev[] = [];
  let question: string | undefined;
  let uncrossed: Ev[] = [];

  const crosses = (e: Ev) => (e.forbids ?? []).some((cap) => line.touches.includes(cap));

  if (pricedAccepted.length) {
    rules.push("T1-accepted-priced");
    verdict = "PRICED";
    status = "FOUND";
    supporting = pricedAccepted;
    overridden = ev.filter((e) => !pricedAccepted.includes(e) && e.authority !== "CLIENT_ACCEPTED");
  } else if (freeBinding.length && limitAccepted.some(crosses)) {
    rules.push("T3-free-vs-accepted-limit");
    verdict = "CONFLICT";
    status = "CONFLICT";
    supporting = freeBinding;
    conflicting = limitAccepted.filter(crosses);
    question = `The sent promise ${quoted(freeBinding[0]!.quote)} and the accepted clause ${quoted(
      conflicting[0]!.quote,
    )} disagree. Which one stands?`;
  } else if (
    freeBinding.length &&
    chargeBinding.some((c) => AUTHORITY_RANK[c.authority] >= AUTHORITY_RANK[freeBinding[0]!.authority])
  ) {
    // A binding charge at least as strong as the strongest free promise: neither
    // simply wins. (A weaker charge, such as an agency message against a
    // client-accepted inclusion, is outranked under T2 instead.)
    rules.push("T4-binding-opposite");
    verdict = "CONFLICT";
    status = "CONFLICT";
    supporting = freeBinding;
    conflicting = chargeBinding
      .filter((c) => AUTHORITY_RANK[c.authority] >= AUTHORITY_RANK[freeBinding[0]!.authority])
      .sort(byRankThenDate);
    const kind = (e: Ev) => (e.authority === "CLIENT_ACCEPTED" ? "accepted" : "sent");
    question = `The ${kind(freeBinding[0]!)} ${quoted(freeBinding[0]!.quote)} and the ${kind(conflicting[0]!)} ${quoted(
      conflicting[0]!.quote,
    )} disagree. Which one stands?`;
  } else if (freeBinding.length) {
    rules.push("T2-binding-free");
    verdict = "INCLUDED";
    status = "FOUND";
    supporting = freeBinding;
    overridden = ev.filter(
      (e) => !freeBinding.includes(e) && AUTHORITY_RANK[e.authority] < AUTHORITY_RANK[freeBinding[0]!.authority],
    );
  } else if (conditional.some((e) => FREE.has(e.effect) && BINDING.has(e.authority))) {
    rules.push("T5-conditional");
    verdict = "CONDITIONAL";
    status = "UNRESOLVED";
    // Only a binding promise can decide the line, even conditionally.
    supporting = conditional.filter((e) => FREE.has(e.effect) && BINDING.has(e.authority)).sort(byRankThenDate);
    const pending = supporting[0]!.conditions.find((c) => c.state === "pending")!;
    question = pending.unlinked
      ? `The promise says ${quoted(pending.label)}, but nothing in the history records whether that has happened. Has it?`
      : `Has ${pending.label}?`;
  } else if (limitAccepted.some(crosses)) {
    rules.push("T6-crosses-accepted-limit");
    verdict = "NEW_WORK_AFFIRMED";
    status = "FOUND";
    supporting = limitAccepted.filter(crosses);
    // Anything else (drafts, internal notes, client claims) is shown as outranked.
    overridden = ev.filter((e) => !supporting.includes(e));
  } else if (ev.length) {
    rules.push("T8-no-binding-evidence");
    verdict = "NONE_FOUND";
    status = "UNRESOLVED";
    // A signed limit the line does not cross does not apply to it: it is not
    // outranked by anything, and the question asks whether the line crosses it.
    uncrossed = limitAccepted.filter((e) => !crosses(e));
    overridden = ev.filter((e) => !uncrossed.includes(e));
  } else {
    rules.push("T9-nothing");
    verdict = "NONE_FOUND";
    status = "UNRESOLVED";
  }

  // Step 4: authorisation, only for new work or nothing found.
  let authorised: Verdict["authorised"] = { kind: "NOT_NEEDED" };
  if (verdict === "PRICED" || verdict === "NEW_WORK_AFFIRMED" || verdict === "NONE_FOUND") {
    const policy = b.policies.find((p) => p.kinds.includes(line.changeKind) && line.hours <= p.maxHours);
    // An approval counts only for the work the client named, at the price the
    // client approved; another approval for the same item is shown, not used.
    // One approval pays once: an approval an earlier line of the quote already
    // charges against does not fit this line either.
    const approvedNow = b.approvals.filter((a) => a.state === "approved" && a.at <= b.asOf);
    const usedBy = (a: { id: string }) => b.usedApprovals?.find((u) => u.id === a.id)?.line;
    const misfitOf = (a: (typeof approvedNow)[number]): Omit<ApprovalMisfit, "approval"> | null => {
      const m = approvalMisfit(line.text, a);
      if (m) return m;
      const n = usedBy(a);
      return n === undefined ? null : { kind: "used", usedBy: n };
    };
    const approved = approvedNow.find((a) => misfitOf(a) === null);
    const misfits: ApprovalMisfit[] = approvedNow.flatMap((a) => {
      const m = misfitOf(a);
      return m ? [{ approval: a, ...m }] : [];
    });
    const pending = b.approvals.find((a) => a.state === "pending" || a.at > b.asOf);
    // A priced change the client accepted is charged through the same door as
    // any other new work: an approval that fits the line and has not paid for
    // another line. (The change order alone names neither the work nor the
    // amount precisely enough to check the line against.)
    if (verdict === "NONE_FOUND" && policy) {
      rules.push("A1-policy");
      authorised = { kind: "POLICY", ref: policy.id };
      status = "FOUND";
    } else if (approved) {
      rules.push("A2-price-approved");
      authorised = { kind: "PRICE_APPROVED", ref: approved.id, approval: approved };
    } else if (misfits.length > 0) {
      const RULE = {
        work: "A5-approval-other-work",
        price: "A5-approval-other-price",
        prices: "A5-approval-other-price",
        recurring: "A5-approval-other-terms",
        used: "A5-approval-used",
      } as const;
      rules.push(RULE[misfits[0]!.kind]);
      authorised = { kind: "APPROVAL_MISMATCH", ref: misfits[0]!.approval.id, misfit: misfits[0]! };
    } else if (pending) {
      rules.push("A3-price-pending");
      authorised = { kind: "PRICE_APPROVAL_PENDING", ref: pending.id };
    } else {
      rules.push("A4-owner-ruling");
      authorised = { kind: "OWNER_RULING_NEEDED" };
    }
  }

  // Recommendation.
  let recommendation: Verdict["recommendation"] = "ASK";
  if (
    (verdict === "PRICED" || verdict === "NEW_WORK_AFFIRMED") &&
    authorised.kind === "PRICE_APPROVED" &&
    status === "FOUND"
  ) {
    recommendation = "CHARGE";
  } else if ((verdict === "INCLUDED" && status === "FOUND") || authorised.kind === "POLICY") {
    recommendation = "NO_CHARGE";
  }

  if (recommendation === "ASK" && !question) {
    const misfit = authorised.misfit;
    const newWork = verdict === "NEW_WORK_AFFIRMED" || verdict === "PRICED";
    if (newWork && misfit) {
      const a = misfit.approval;
      const approvedFor = `The client approved ${a.currency} ${a.amount} for ${quoted(a.work)}${a.messageId ? ` (${a.messageId})` : ""}`;
      const money = (p: { currency: string; amount: number }) => `${p.currency} ${p.amount}`;
      question =
        misfit.kind === "used"
          ? `The client's ${a.currency} ${a.amount} approval for ${quoted(a.work)}${a.messageId ? ` (${a.messageId})` : ""} already covers line ${misfit.usedBy} of this quote. Is this more work the client must approve?`
          : misfit.kind === "price" && misfit.stated
            ? `${approvedFor}, but this line says ${money(misfit.stated)}. Which price stands?`
            : misfit.kind === "prices" && misfit.prices
              ? `${approvedFor}, but this line states more than one price (${misfit.prices.map(money).join(", ")}). Which price stands?`
              : misfit.kind === "recurring" && misfit.terms
                ? `${approvedFor}, but this line charges it ${quoted(misfit.terms)}. Did the client approve that?`
                : `${approvedFor}. Does that cover ${quoted(line.text)}? If not, quote it first.`;
    } else if (verdict === "PRICED") {
      question = `The client accepted ${quoted(supporting[0]!.quote)}, but no approved price fits ${quoted(line.text)}. Has the client approved its price?`;
    } else if (verdict === "NEW_WORK_AFFIRMED" && authorised.kind === "PRICE_APPROVAL_PENDING") {
      question = `This is new work. Has the client approved the price for ${quoted(line.text)}?`;
    } else if (verdict === "NEW_WORK_AFFIRMED") {
      question = `This is new work with no approved price. Quote it to the client first?`;
    } else {
      // Say what the remaining evidence actually is, so the question is useful.
      const signedLimit = uncrossed[0];
      const sentLimit = ev.find((e) => e.authority === "AGENCY_SENT" && LIMITING.has(e.effect) && crosses(e));
      const claim = ev.find((e) => e.effect === "CLAIM_INCLUDED");
      const draftFree = ev.find((e) => e.authority === "AGENCY_DRAFT" && FREE.has(e.effect));
      const internal = ev.find((e) => e.authority === "INTERNAL" && e.effect === "CHARGE_INTENT");
      if (signedLimit) {
        rules.push("Q-limit-not-crossed");
        const stop = /[.!?]$/.test(signedLimit.quote) ? "" : ".";
        question = `${describeSource(signedLimit)} says ${quoted(signedLimit.quote)}${stop} Does this line do what that excludes (write to an outside system)? If so, it is new work the client must approve first.`;
      } else if (sentLimit) {
        question = `The agency said ${quoted(sentLimit.quote)}, but the client never accepted it. Agree the scope with the client before charging?`;
      } else if (claim) {
        question = `The client says ${quoted(claim.quote)}, but nothing the agency sent or the client accepted shows it. Check with the client before charging?`;
      } else if (internal && !draftFree) {
        question = `Only an internal note says ${quoted(internal.quote)}; nothing the client saw says so. Charge it, include it, or ask the client?`;
      } else if (draftFree) {
        question = `Only an unsent draft promised this free (${quoted(draftFree.quote)}). Charge it, include it, or ask the client?`;
      } else {
        question = `Nothing the agency sent or the client accepted covers ${quoted(
          line.text,
        )}. Charge it, include it, or ask the client?`;
      }
    }
  }

  const decisiveLinks: DecisiveLink[] = [
    ...resolution.via.map((v) => ({
      id: v.linkId,
      type: "NAMES",
      label: `${quoted(v.aliasText)} names ${resolution.deliverableName}`,
    })),
    ...[...supporting, ...conflicting].flatMap((e) => [
      {
        id: e.links.about,
        type: "ABOUT",
        label: `${describeSource(e)} ${quoted(e.quote)} is about ${resolution.deliverableName}`,
      },
      ...(e.links.accepted
        ? [{ id: e.links.accepted, type: "ACCEPTED_IN", label: `the client accepted the agreement that says ${quoted(e.quote)}` }]
        : []),
      ...e.conditions
        .filter((c) => c.linkId)
        .map((c) => ({ id: c.linkId, type: "REQUIRES", label: `the promise requires that ${c.label}` })),
      // A condition the answer counts as met (or ruled out) rests on the message that settled it.
      ...e.conditions.flatMap((c) =>
        c.settled
          ? [{
              id: c.settled.linkId,
              type: c.state === "failed" ? "FAILED_BY" : "SATISFIED_BY",
              label: `${c.settled.messageId} shows that ${c.label}`,
            }]
          : [],
      ),
    ]),
    ...(authorised.approval
      ? [{
          id: authorised.approval.linkId,
          type: "FOR",
          label: `the client's approval ${quoted(authorised.approval.quote ?? authorised.approval.id)} is for ${resolution.deliverableName}`,
        }]
      : []),
  ];

  return {
    ...base,
    status,
    recommendation,
    committed: { verdict, supporting, conflicting, overridden, outOfScope: [...outOfScope, ...uncrossed] },
    authorised,
    ...(question ? { question } : {}),
    rulesFired: rules,
    decisiveLinks,
  };
}
