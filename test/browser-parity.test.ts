// The browser build runs the same engine on Relate compiled to WebAssembly
// (@relate/relate-wasm). Here, under Node, the committed store is loaded into
// that engine exactly as the browser loads it, and every answer is compared
// with the embedded Node.js store: same graph, same verdicts, same what-ifs,
// same timeline.
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initSync, RelateDb } from "@relate/relate-wasm";
import { copyStoreToTemp, openStore, type Store } from "../src/graph/db.ts";
import { browserStore } from "../src/graph/browser-store.ts";
import { exportSnapshot, loadSnapshot } from "../src/graph/snapshot.ts";
import { storeSha } from "../src/graph/dump.ts";
import { checkQuote, whatIfCheck } from "../src/engine/check.ts";
import { evidenceGraph } from "../src/engine/evidence-graph.ts";
import { quoteTimeline } from "../src/engine/timeline.ts";
import { whereItStands } from "../src/engine/thread.ts";
import { COMMITTED_STORE, DATA } from "../src/paths.ts";

const RECORDED_SHA = readFileSync(`${DATA}/STORE_SHA`, "utf8").trim();

let node: Store;
let web: Store;

beforeAll(() => {
  const require = createRequire(import.meta.url);
  initSync({ module: readFileSync(require.resolve("@relate/relate-wasm/relate_bg.wasm")) });
  node = openStore(copyStoreToTemp(COMMITTED_STORE, "parity"));
  const db = new RelateDb();
  loadSnapshot(db, exportSnapshot(openStore(COMMITTED_STORE, { readOnly: true })));
  web = browserStore(db);
});

const answers = (s: Store, opts: { asOf?: string } = {}) =>
  checkQuote(s, "Q-DEMO", opts).verdicts.map((v) => [v.n, v.recommendation, v.question ?? null, v.rulesFired]);

describe("the browser build (Relate compiled to WebAssembly)", () => {
  it("holds exactly the committed graph: same store hash", () => {
    expect(storeSha(web)).toBe(RECORDED_SHA);
  });

  it("gives the same three answers, with the same evidence", () => {
    expect(answers(web)).toEqual(answers(node));
    const ev = (s: Store) =>
      checkQuote(s, "Q-DEMO").verdicts.map((v) => [
        v.committed.supporting.map((e) => [e.commitmentId, e.authority, e.source.messageId]),
        v.committed.overridden.map((e) => e.commitmentId),
        v.decisiveLinks.map((l) => l.id),
      ]);
    expect(ev(web)).toEqual(ev(node));
  });

  it("gives the same timeline, and the same answers at every moment on it", () => {
    const t = quoteTimeline(web, "Q-DEMO");
    expect(t).toEqual(quoteTimeline(node, "Q-DEMO"));
    for (const e of t.events) expect(answers(web, { asOf: e.at })).toEqual(answers(node, { asOf: e.at }));
  });

  it("follows the same reply chains for every question, at every moment on the timeline", () => {
    for (const asOf of ["2026-10-05T10:00:00Z", ...quoteTimeline(node, "Q-DEMO").events.map((e) => e.at)]) {
      const stands = (s: Store) => checkQuote(s, "Q-DEMO", { asOf }).verdicts.map((v) => whereItStands(s, v, asOf));
      expect(stands(web), asOf).toEqual(stands(node));
    }
    expect(whereItStands(web, checkQuote(web, "Q-DEMO").verdicts[2]!, "2026-10-05T10:00:00Z")?.messages.length).toBe(3);
  });

  it("draws the same evidence graph for every line's item, at every moment on the timeline", () => {
    for (const item of ["D-DASH", "D-LIST", "D-WA"]) {
      expect(evidenceGraph(web, item)).toEqual(evidenceGraph(node, item));
      for (const e of quoteTimeline(node, "Q-DEMO").events) {
        expect(evidenceGraph(web, item, e.at), `${item} ${e.at}`).toEqual(evidenceGraph(node, item, e.at));
      }
    }
  });

  it("gives the same what-if for every link around every line, and puts the graph back each time", () => {
    const links = new Set(["D-DASH", "D-LIST", "D-WA"].flatMap((item) => evidenceGraph(node, item).links.map((l) => l.id)));
    expect(links.size).toBeGreaterThan(30);
    for (const link of links) {
      const a = whatIfCheck(web, "Q-DEMO", link);
      const b = whatIfCheck(node, "Q-DEMO", link);
      const shape = (w: typeof a) => [
        w.without.verdicts.map((v) => [v.recommendation, v.question ?? null]),
        w.explanations,
        w.afterRollback.storeSha,
      ];
      expect(shape(a), link).toEqual(shape(b));
    }
    expect(storeSha(web)).toBe(RECORDED_SHA);
  });

  it("refuses a what-if on a link that does not exist, and changes nothing", () => {
    expect(() => web.whatIf("NOPE", () => 1)).toThrow('No link with id "NOPE"');
    expect(storeSha(web)).toBe(RECORDED_SHA);
  });
});
