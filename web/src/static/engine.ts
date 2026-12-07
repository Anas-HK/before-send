// The browser build's backend: the same engine as the Node.js server, on
// Relate compiled to WebAssembly, answering the same calls the page makes to
// the server's JSON API. Nothing leaves the browser.
import init, { RelateDb } from "@relate/relate-wasm";
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";
import { browserStore } from "../../../src/graph/browser-store.ts";
import { loadSnapshot, type Snapshot } from "../../../src/graph/snapshot.ts";
import type { Store } from "../../../src/graph/store.ts";
import { checkCustomLine, checkQuote, whatIfCheck } from "../../../src/engine/check.ts";
import { present } from "../../../src/engine/present.ts";
import { loadQuote } from "../../../src/engine/check.ts";
import { quoteTimeline } from "../../../src/engine/timeline.ts";
import type { CustomLine, LineVerdict, QuoteCheck, Timeline, WhatIf } from "../api.ts";

type Shipped = Snapshot & { storeSha: string };

let snapshot: Shipped | null = null;
let db: RelateDb | null = null;
let starting: Promise<Store> | null = null;

/** Start Relate and load the graph once, however many calls arrive while it starts. */
function ready(): Promise<Store> {
  starting ??= (async () => {
    await init({ module_or_path: wasmUrl });
    const r = await fetch(new URL("store.json", document.baseURI));
    if (!r.ok) throw new Error(`Could not load the project graph (store.json answered ${r.status}).`);
    snapshot = (await r.json()) as Shipped;
    db = new RelateDb();
    loadSnapshot(db, snapshot);
    return browserStore(db, "browser");
  })();
  starting.catch(() => {
    starting = null;
  });
  return starting;
}

export const browserApi = {
  async check(quoteId: string, asOf: string | null): Promise<QuoteCheck> {
    const s = await ready();
    const c = checkQuote(s, quoteId, asOf ? { asOf } : {});
    return { ...c, shippedStoreSha: snapshot!.storeSha, verdicts: c.verdicts.map((v) => present(s, v, c.asOf)) };
  },
  async timeline(quoteId: string): Promise<Timeline> {
    return quoteTimeline(await ready(), quoteId);
  },
  async whatIf(quoteId: string, linkId: string, asOf: string | null): Promise<WhatIf> {
    return whatIfCheck(await ready(), quoteId, linkId, asOf ? { asOf } : {});
  },
  async checkLine(quoteId: string, line: CustomLine, asOf: string | null): Promise<LineVerdict> {
    const s = await ready();
    const at = asOf ?? loadQuote(s, quoteId).at;
    const v = checkCustomLine(
      s,
      quoteId,
      { text: line.text, changeKind: line.changeKind, touches: line.touchesOutside ? ["write_external"] : [] },
      at,
    );
    return present(s, v, at);
  },
  async reset(): Promise<{ ok: boolean }> {
    await ready();
    db!.reset();
    loadSnapshot(db!, snapshot!);
    return { ok: true };
  },
};
