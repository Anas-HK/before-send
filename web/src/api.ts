// Shapes returned by the JSON API (the server's own types, imported as types only).
import type { EvidenceGraph, Timeline, Verdict } from "../../src/engine/types.ts";

export type { Verdict, EvidenceGraph, Timeline };
export type { Ev, TimelineEvent } from "../../src/engine/types.ts";

export type LineVerdict = Verdict & { graph: EvidenceGraph | null };

export interface QuoteCheck {
  quoteId: string;
  title: string;
  quoteAt: string;
  asOf: string;
  storeSha: string;
  engineVersion: string;
  verdicts: LineVerdict[];
}

export interface WhatIf {
  link: { id: string; type: string; label: string };
  before: { verdicts: Verdict[]; storeSha: string };
  without: { verdicts: Verdict[] };
  afterRollback: { verdicts: Verdict[]; storeSha: string };
  explanations: string[];
}

async function json<T>(r: Response): Promise<T> {
  const body = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? `The checker answered ${r.status}.`);
  return body;
}

const asOfQuery = (asOf: string | null) => (asOf ? `asOf=${encodeURIComponent(asOf)}` : "");

export const api = {
  check: (quoteId: string, asOf: string | null = null) =>
    fetch(`/api/quotes/${encodeURIComponent(quoteId)}/check?${asOfQuery(asOf)}`).then((r) => json<QuoteCheck>(r)),
  timeline: (quoteId: string) =>
    fetch(`/api/quotes/${encodeURIComponent(quoteId)}/timeline`).then((r) => json<Timeline>(r)),
  whatIf: (quoteId: string, linkId: string, asOf: string | null = null) =>
    fetch(
      `/api/quotes/${encodeURIComponent(quoteId)}/what-if?link=${encodeURIComponent(linkId)}&${asOfQuery(asOf)}`,
    ).then((r) => json<WhatIf>(r)),
  reset: () =>
    fetch("/api/reset", { method: "POST", headers: { "x-before-send": "1" } }).then((r) => json<{ ok: boolean }>(r)),
};
