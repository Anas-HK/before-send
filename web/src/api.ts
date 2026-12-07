// Shapes returned by the JSON API (the server's own types, imported as types only).
import type { EvidenceGraph, Timeline, Verdict, WhereItStands } from "../../src/engine/types.ts";

export type { Verdict, EvidenceGraph, Timeline };
export type { Ev, TimelineEvent } from "../../src/engine/types.ts";

export type LineVerdict = Verdict & { graph: EvidenceGraph | null; whereItStands: WhereItStands | null };

export interface QuoteCheck {
  quoteId: string;
  title: string;
  quoteAt: string;
  asOf: string;
  storeSha: string;
  engineVersion: string;
  verdicts: LineVerdict[];
  /** Browser build only: the committed store's hash, shipped with the page. */
  shippedStoreSha?: string;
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

/** A line of your own: its text, its kind of change, and whether it writes to an outside system. */
export interface CustomLine {
  text: string;
  changeKind: string;
  touchesOutside: boolean;
}

/** The page served by `npm start`: the Node.js server's JSON API. */
const serverApi = {
  check: (quoteId: string, asOf: string | null = null) =>
    fetch(`/api/quotes/${encodeURIComponent(quoteId)}/check?${asOfQuery(asOf)}`).then((r) => json<QuoteCheck>(r)),
  timeline: (quoteId: string) =>
    fetch(`/api/quotes/${encodeURIComponent(quoteId)}/timeline`).then((r) => json<Timeline>(r)),
  whatIf: (quoteId: string, linkId: string, asOf: string | null = null) =>
    fetch(
      `/api/quotes/${encodeURIComponent(quoteId)}/what-if?link=${encodeURIComponent(linkId)}&${asOfQuery(asOf)}`,
    ).then((r) => json<WhatIf>(r)),
  checkLine: (quoteId: string, line: CustomLine, asOf: string | null = null) =>
    fetch(
      `/api/quotes/${encodeURIComponent(quoteId)}/check-line?text=${encodeURIComponent(line.text)}&kind=${encodeURIComponent(
        line.changeKind,
      )}${line.touchesOutside ? "&touches=write_external" : ""}&${asOfQuery(asOf)}`,
    ).then((r) => json<LineVerdict>(r)),
  reset: () =>
    fetch("/api/reset", { method: "POST", headers: { "x-before-send": "1" } }).then((r) => json<{ ok: boolean }>(r)),
};

/** True in the browser build (GitHub Pages): the engine runs in this tab on Relate compiled to WebAssembly. */
export const IN_BROWSER = import.meta.env.VITE_IN_BROWSER === "1";

const inBrowser = () => import("./static/engine.ts").then((m) => m.browserApi);

export const api: typeof serverApi = IN_BROWSER
  ? {
      check: (q, asOf = null) => inBrowser().then((b) => b.check(q, asOf)),
      timeline: (q) => inBrowser().then((b) => b.timeline(q)),
      whatIf: (q, link, asOf = null) => inBrowser().then((b) => b.whatIf(q, link, asOf)),
      checkLine: (q, line, asOf = null) => inBrowser().then((b) => b.checkLine(q, line, asOf)),
      reset: () => inBrowser().then((b) => b.reset()),
    }
  : serverApi;
