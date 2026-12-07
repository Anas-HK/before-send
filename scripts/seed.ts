// npm run seed -- --source data/story --out data/store [--force]
import { existsSync, readdirSync, rmSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openStore } from "../src/graph/db.ts";
import { readSource, seedStore } from "../src/graph/seed.ts";
import { storeSha } from "../src/graph/dump.ts";
import { ROOT } from "../src/paths.ts";

const { values } = parseArgs({
  options: {
    source: { type: "string" },
    out: { type: "string" },
    force: { type: "boolean", default: false },
  },
});

function abs(p: string): string {
  return isAbsolute(p) ? p : resolve(ROOT, p);
}

if (!values.source || !values.out) {
  console.error("Usage: npm run seed -- --source <folder> --out <store folder> [--force]");
  process.exit(2);
}
const source = abs(values.source);
const out = abs(values.out);

if (existsSync(out) && readdirSync(out).length > 0) {
  if (!values.force) {
    console.error(`${out} is not empty. Pass --force to rebuild it.`);
    process.exit(2);
  }
  rmSync(out, { recursive: true, force: true });
}

// The JSON snapshot codec gives a store whose graph is one readable,
// diffable graph.json. It must be set before the store is first created.
process.env.RELATE_SNAPSHOT_FORMAT = "json";
const store = openStore(out);
seedStore(store, readSource(source));
console.log(`Seeded ${out}`);
console.log(`STORE_SHA ${storeSha(store)}`);
