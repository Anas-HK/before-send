// npm run seed  (or: tsx scripts/seed.ts --source <folder> --out <store> [--force] [--sha-file <file>])
//
// Safe rebuild: the new data is read and validated first, the new store is
// built in a separate process into a sibling folder, and only after that
// succeeds does it replace the old store. A malformed story never leaves the
// existing store broken. (@relate/relate 1.5.0 cannot close a store, so the
// build runs in a child process: its exit releases the store for the swap.)
// First: refuse an unsupported machine before Relate's native library loads.
import "../src/preflight.ts";
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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
    "build-into": { type: "string" },
  },
});

function abs(p: string): string {
  return isAbsolute(p) ? p : resolve(ROOT, p);
}

if (!values.source || (!values.out && !values["build-into"])) {
  console.error("Usage: npm run seed -- --source <folder> --out <store folder> [--force]");
  process.exit(2);
}
const source = abs(values.source);

// Child mode: build a brand-new store into an empty folder and print its hash.
if (values["build-into"]) {
  // The JSON snapshot codec gives a store whose graph is one readable,
  // diffable graph.json. It must be set before the store is first created.
  process.env.RELATE_SNAPSHOT_FORMAT = "json";
  const store = openStore(abs(values["build-into"]));
  seedStore(store, readSource(source));
  console.log(storeSha(store));
  process.exit(0);
}

const out = abs(values.out!);
if (existsSync(out) && readdirSync(out).length > 0 && !values.force) {
  console.error(`${out} is not empty. Pass --force to rebuild it.`);
  process.exit(2);
}

// 1. Read and validate before touching anything.
const src = readSource(source);
// The demo story must also have its agreed size: 80-120 messages.
const isDemoStory = resolve(source) === resolve(ROOT, "data", "story");
const problems = validateStory(src.messages, src.facts, isDemoStory ? { messageCount: [80, 120] } : {});
if (problems.length) {
  console.error(`The story has problems; nothing was changed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

// 2. Build beside the old store, in a child process.
const building = `${out}.building`;
rmSync(building, { recursive: true, force: true });
const child = spawnSync(
  process.execPath,
  ["--import", "tsx", fileURLToPath(import.meta.url), "--source", source, "--build-into", building],
  { cwd: ROOT, encoding: "utf8" },
);
if (child.status !== 0) {
  rmSync(building, { recursive: true, force: true });
  console.error(`Building the new store failed; the old store is untouched.\n${child.stderr}`);
  process.exit(1);
}
const sha = child.stdout.trim().split("\n").pop()!;

// 3. Swap it in.
rmSync(out, { recursive: true, force: true });
renameSync(building, out);
console.log(`Seeded ${out}`);
console.log(`STORE_SHA ${sha}`);
if (values["sha-file"]) writeFileSync(abs(values["sha-file"]), `${sha}\n`);
