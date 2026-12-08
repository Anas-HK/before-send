// Check a quote: resolve each line, gather its evidence, decide. A what-if
// runs the same check with one link deleted inside a rolled-back transaction.
import type { Store } from "../graph/store.ts";
import { gatherEvidence } from "../graph/gather.ts";
import { storeSha } from "../graph/dump.ts";
import { dt, iso } from "../graph/time.ts";
import { ENGINE_VERSION } from "../paths.ts";
import { decide } from "./decide.ts";
import { explainChange, type LinkInfo } from "./explain.ts";
import { resolveLine } from "./resolve.ts";
import { splitTasks } from "./text.ts";
import type { Candidate, ChangeKind, QuoteLineIn, Resolution, Verdict } from "./types.ts";

export interface QuoteCheck {
  quoteId: string;
  title: string;
  quoteAt: string;
  asOf: string;
  storeSha: string;
  engineVersion: string;
  verdicts: Verdict[];
}

export interface WhatIfCheck {
  link: LinkInfo;
  before: QuoteCheck;
  without: QuoteCheck;
  afterRollback: QuoteCheck;
  explanations: string[];
}

export function loadQuote(store: Store, quoteId: string) {
  const rows = store.run(
    `MATCH (q:Quote {id: $id})-[:HAS_LINE]->(l:QuoteLine)
     RETURN q.title AS title, q.at AS at, l.id AS id, l.n AS n, l.text AS text,
            l.changeKind AS changeKind, l.hours AS hours, l.touches AS touches
     ORDER BY n`,
    { id: quoteId },
  );
  if (rows.length === 0) throw new Error(`No quote "${quoteId}" in this store.`);
  const lines: QuoteLineIn[] = rows.map((r) => ({
    id: r.id as string,
    n: Number(r.n),
    text: r.text as string,
    changeKind: r.changeKind as ChangeKind,
    hours: Number(r.hours),
    touches: (r.touches as string[] | null) ?? [],
  }));
  return { title: rows[0]!.title as string, at: iso(rows[0]!.at), lines };
}

/**
 * A line that holds more than one piece of work is checked as one line only
 * when every piece is about the same item. Otherwise a promise or approval for
 * one piece would decide the others too: the answer is ASK, to split the line.
 * null means the line is one piece of work, or every piece names the same item.
 */
function resolveTasks(store: Store, text: string, asOf: string): Resolution | null {
  const tasks = splitTasks(text);
  if (tasks.length < 2) return null;
  const parts = tasks.map((t) => ({ text: t, r: resolveLine(store, t, asOf) }));
  const items = parts.map((p) => (p.r.kind === "one" ? p.r.deliverableId : null));
  if (items.every((id) => id !== null && id === items[0])) return null;
  const candidates: Candidate[] = parts.flatMap((p) =>
    p.r.kind === "one"
      ? [{ deliverableId: p.r.deliverableId, deliverableName: p.r.deliverableName, viaAlias: p.r.via[0]!.aliasText, linkId: p.r.via[0]!.linkId }]
      : [],
  );
  return {
    kind: "several",
    tasks: parts.map((p) => ({ text: p.text, item: p.r.kind === "one" ? p.r.deliverableName : null })),
    candidates,
  };
}

export function checkLine(
  store: Store,
  line: QuoteLineIn,
  asOf: string,
  usedApprovals: { id: string; line: number }[] = [],
): Verdict {
  const resolution: Resolution = resolveTasks(store, line.text, asOf) ?? resolveLine(store, line.text, asOf);
  const gathered =
    resolution.kind === "one"
      ? gatherEvidence(store, resolution.deliverableId, line, asOf)
      : { evidence: [], policies: [], approvals: [] };
  return decide({ line, asOf, resolution, ...gathered, usedApprovals });
}

/**
 * Check a quote's lines in order. One approval pays once: once a line charges
 * against a price approval, later lines cannot use the same approval.
 */
export function checkLines(store: Store, lines: QuoteLineIn[], asOf: string): Verdict[] {
  const used: { id: string; line: number }[] = [];
  return lines.map((l) => {
    const v = checkLine(store, l, asOf, used);
    if (v.recommendation === "CHARGE" && v.authorised.approval) used.push({ id: v.authorised.approval.id, line: l.n });
    return v;
  });
}

/** The approvals a quote's own lines charge against, as of a moment. */
function approvalsUsedBy(verdicts: Verdict[]): { id: string; line: number }[] {
  return verdicts.flatMap((v) =>
    v.recommendation === "CHARGE" && v.authorised.approval ? [{ id: v.authorised.approval.id, line: v.n }] : [],
  );
}

export interface CustomLineInput {
  text: string;
  changeKind: string;
  hours?: number;
  /** Capabilities the work touches, e.g. ["write_external"] for work that writes to an outside system. */
  touches?: string[];
}

const CHANGE_KINDS: readonly ChangeKind[] = ["design_tweak", "new_feature", "backend", "revision"];
const CAPABILITIES = ["write_external"];

/**
 * Check a line of your own as if it were added to a quote: the same resolver,
 * evidence and rules as the quote's own lines, as of the quote's date (or the
 * moment given). Nothing is written to the graph.
 */
export function checkCustomLine(store: Store, quoteId: string, input: CustomLineInput, asOf?: string): Verdict {
  const text = input.text.trim();
  if (!text) throw new Error("Write the line's text, for example: Spacing fixes on the Design v4 screens.");
  if (text.length > 200) throw new Error("Keep the line under 200 characters.");
  if (!CHANGE_KINDS.includes(input.changeKind as ChangeKind)) {
    throw new Error(`Change kind must be one of: ${CHANGE_KINDS.join(", ")}.`);
  }
  const touches = input.touches ?? [];
  if (!touches.every((t) => CAPABILITIES.includes(t))) {
    throw new Error(`The only capability a line can touch is ${CAPABILITIES.join(", ")}.`);
  }
  const hours = input.hours ?? 1;
  if (!Number.isFinite(hours) || hours < 0 || hours > 1000) throw new Error("Hours must be a number from 0 to 1000.");
  const q = loadQuote(store, quoteId);
  const at = asOf ?? q.at;
  dt(at);
  // As if added after the quote's own lines: approvals they already charge against are taken.
  const used = approvalsUsedBy(checkLines(store, q.lines, at));
  return checkLine(store, { id: `${quoteId}-TRY`, n: 0, text, changeKind: input.changeKind as ChangeKind, hours, touches }, at, used);
}

export function checkQuote(
  store: Store,
  quoteId: string,
  opts: { asOf?: string; line?: number } = {},
): QuoteCheck {
  const q = loadQuote(store, quoteId);
  const asOf = opts.asOf ?? q.at;
  dt(asOf); // validates the format early with a readable message
  const lines = opts.line === undefined ? q.lines : q.lines.filter((l) => l.n === opts.line);
  if (lines.length === 0) throw new Error(`Quote ${quoteId} has no line ${opts.line}.`);
  return {
    quoteId,
    title: q.title,
    quoteAt: q.at,
    asOf,
    storeSha: storeSha(store),
    engineVersion: ENGINE_VERSION,
    // Every line is checked in order (for which approvals earlier lines use); the filter comes after.
    verdicts: checkLines(store, q.lines, asOf).filter((v) => lines.some((l) => l.id === v.lineId)),
  };
}

export function describeLink(store: Store, linkId: string): LinkInfo {
  const rows = store.run(
    `MATCH (a)-[l]->(b) WHERE l.id = $id
     RETURN type(l) AS type, labels(a) AS al, properties(a) AS ap, labels(b) AS bl, properties(b) AS bp`,
    { id: linkId },
  );
  const r = rows[0];
  if (!r) throw new Error(`No link with id "${linkId}" in this store.`);
  const type = r.type as string;
  const ap = r.ap as Record<string, unknown>;
  const bp = r.bp as Record<string, unknown>;
  const al = r.al as string[];
  let label: string;
  switch (type) {
    case "NAMES":
      label = `"${ap.text}" names ${bp.name}`;
      break;
    case "ABOUT":
      label = `the commitment "${ap.quote}" is about ${bp.name}`;
      break;
    case "FROM":
      label = al.includes("Alias")
        ? `the name "${ap.text}" first appears in ${bp.id}`
        : al.includes("PriceApproval")
          ? `the ${ap.currency} ${String(ap.amount)} approval is quoted from ${bp.id}`
          : `"${ap.quote}" is quoted from ${bp.id}`;
      break;
    case "BY":
      label = `${ap.id} was written by ${bp.name}`;
      break;
    case "PART_OF":
      label = `${ap.label} is part of "${bp.title}"`;
      break;
    case "SENT_IN":
      label = `"${ap.title}" was sent in ${bp.id}`;
      break;
    case "ACCEPTED_IN":
      label = `"${ap.title}" was accepted by the client in ${bp.id}`;
      break;
    case "FOR":
      label = `the ${ap.currency} ${String(ap.amount)} price approval is for ${bp.name}`;
      break;
    case "REQUIRES":
      label = `"${ap.quote}" holds only if ${bp.label}`;
      break;
    case "SATISFIED_BY":
    case "FAILED_BY":
      label = `"${ap.label}" is ${type === "SATISFIED_BY" ? "met" : "ruled out"} by ${bp.id}`;
      break;
    default:
      label = `${String(ap.id)} ${type} ${String(bp.id)}`;
  }
  return { id: linkId, type, label };
}

export function whatIfCheck(
  store: Store,
  quoteId: string,
  linkId: string,
  opts: { asOf?: string; line?: number } = {},
): WhatIfCheck {
  const link = describeLink(store, linkId);
  const before = checkQuote(store, quoteId, opts);
  const without = store.whatIf(linkId, () => checkQuote(store, quoteId, opts));
  const afterRollback = checkQuote(store, quoteId, opts);
  const explanations = before.verdicts.map((b, i) => explainChange(b, without.verdicts[i]!, link));
  return { link, before, without, afterRollback, explanations };
}
