// npm run experiment:edges  ->  results/edge-removal.md and .json
// Runs on a temp copy of the committed store; the committed files are never
// opened for writing.
// First: refuse an unsupported machine before Relate's native library loads.
import "../src/preflight.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { copyStoreToTemp, openStore } from "../src/graph/db.ts";
import { experimentMarkdown, runEdgeRemoval } from "../src/engine/experiment.ts";
import { COMMITTED_STORE, ROOT } from "../src/paths.ts";

const store = openStore(copyStoreToTemp(COMMITTED_STORE, "experiment"));
const result = runEdgeRemoval(store, process.argv[2] ?? "Q-DEMO");
const dir = resolve(ROOT, "results");
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, "edge-removal.json"), JSON.stringify(result, null, 2) + "\n");
writeFileSync(resolve(dir, "edge-removal.md"), experimentMarkdown(result));
for (const s of result.summary) {
  console.log(`Line ${s.line}: ${s.links} links removed one at a time, ${s.changed} changed the answer`);
}
console.log("Wrote results/edge-removal.md and results/edge-removal.json");
