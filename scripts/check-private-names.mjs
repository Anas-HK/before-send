// Refuse any real client or person name in tracked files (or, with --history,
// in any commit). The list lives in .private/banned-names.txt, which is
// gitignored and never committed: committing it would publish the names.
//
//   node scripts/check-private-names.mjs            tracked files; notice if no list
//   node scripts/check-private-names.mjs --strict   fail if the list is missing
//   node scripts/check-private-names.mjs --history  every commit; implies --strict
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listPath = join(root, ".private", "banned-names.txt");
const history = process.argv.includes("--history");
const strict = history || process.argv.includes("--strict");

if (!existsSync(listPath)) {
  const msg = "No .private/banned-names.txt: the private-names check cannot run.";
  if (strict) {
    console.error(`${msg} Create it (one real name per line) before publishing.`);
    process.exit(1);
  }
  console.log(`${msg} Skipping.`);
  process.exit(0);
}

const names = readFileSync(listPath, "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));
if (names.length === 0) {
  console.error(".private/banned-names.txt is empty.");
  process.exit(strict ? 1 : 0);
}

const patternArgs = names.flatMap((n) => ["-e", n]);
const revs = history
  ? execFileSync("git", ["rev-list", "--all"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean)
  : [];

let out = "";
try {
  out = execFileSync("git", ["grep", "-n", "-I", "-i", "-F", ...patternArgs, ...revs, "--"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (e) {
  // git grep exits 1 when nothing matches.
  if (e.status === 1) out = "";
  else throw e;
}

if (out.trim()) {
  console.error(`Private names found${history ? " in git history" : ""}:`);
  // Print locations only, never the matched text again in full.
  for (const line of out.trim().split("\n")) console.error("  " + line.split(":").slice(0, history ? 3 : 2).join(":"));
  process.exit(1);
}
console.log(`No private names found${history ? ` in ${revs.length} commits` : " in tracked files"}.`);
