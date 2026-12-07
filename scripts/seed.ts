// npm run seed -- --source data/story --out data/store [--force]
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openStore } from "../src/graph/db.ts";
import { readSource, seedStore } from "../src/graph/seed.ts";
import { validateStory } from "../src/graph/validate-story.ts";
import { storeSha } from "../src/graph/dump.ts";
import { ROOT } from "../src/paths.ts";

const { values } = parseArgs({
  options: {
    source: { type: "string" },
    out: { type: "string" },
    force: { type: "boolean", default: false },
    "sha-file": { type: "string" },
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
const src = readSource(source);
const problems = validateStory(src.messages, src.facts);
if (problems.length && source.endsWith("story")) {
  console.error(`The story has problems:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
seedStore(store, src);
const sha = storeSha(store);
console.log(`Seeded ${out}`);
console.log(`STORE_SHA ${sha}`);
if (values["sha-file"]) writeFileSync(abs(values["sha-file"]), `${sha}\n`);
