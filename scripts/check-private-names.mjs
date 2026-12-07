// Refuse any real client or person name in the repository. The list lives in
// .private/banned-names.txt, which is gitignored and never committed:
// committing it would publish the names.
//
//   node scripts/check-private-names.mjs            tracked files; notice if no list
//   node scripts/check-private-names.mjs --strict   fail if the list is missing
//   node scripts/check-private-names.mjs --history  every commit's files, every commit
//                                                    message and every file name ever
//                                                    committed; implies --strict
//
// Every file is read as text, including files .gitattributes marks binary:
// the committed store (data/store/graph.json holds every message) and the
// built page are exactly where a name could hide. Screenshots are images and
// must be checked by eye.
//
// BANNED_NAMES_FILE overrides the list's path (used by the tests).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listPath = process.env.BANNED_NAMES_FILE ?? join(root, ".private", "banned-names.txt");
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
  console.error("The banned-names list is empty.");
  process.exit(strict ? 1 : 0);
}
const lower = names.map((n) => n.toLowerCase());
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

const hits = [];

// 1. File contents, read as text whatever their attributes say.
const revs = history ? git(["rev-list", "--all"]).split("\n").filter(Boolean) : [];
try {
  const out = git(["grep", "-n", "-a", "-i", "-F", ...names.flatMap((n) => ["-e", n]), ...revs, "--"]);
  for (const line of out.trim().split("\n").filter(Boolean)) {
    // Locations only, never the matched text again.
    hits.push(`file: ${line.split(":").slice(0, history ? 3 : 2).join(":")}`);
  }
} catch (e) {
  if (e.status !== 1) throw e; // git grep exits 1 when nothing matches
}

if (history) {
  // 2. Commit messages.
  for (const entry of git(["log", "--all", "--format=%H%x00%B%x01"]).split("\x01")) {
    const [sha, body = ""] = entry.replace(/^\n/, "").split("\x00");
    if (sha && lower.some((n) => body.toLowerCase().includes(n))) hits.push(`commit message: ${sha.slice(0, 12)}`);
  }
  // 3. Every file name ever committed.
  const paths = new Set(git(["log", "--all", "--name-only", "--format="]).split("\n").filter(Boolean));
  for (const p of paths) if (lower.some((n) => p.toLowerCase().includes(n))) hits.push(`file name: ${p}`);
}

if (hits.length) {
  console.error(`Private names found${history ? " in git history" : ""}:`);
  for (const h of [...new Set(hits)]) console.error(`  ${h}`);
  process.exit(1);
}
console.log(
  history
    ? `No private names found in ${revs.length} commits (file contents as text, commit messages, file names).`
    : "No private names found in tracked files.",
);
