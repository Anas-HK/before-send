// npm run check -- [QUOTE_ID] [--line N] [--without LINK_ID] [--as-of ISO] [--json] [--store DIR]
//
// Without --store, the committed store (data/store) is used: opened read-only
// for a plain check, or copied to a temp folder first for a what-if, so the
// committed files are never opened for writing.
// First: refuse an unsupported machine before Relate's native library loads.
import "../src/preflight.ts";
import { parseArgs } from "node:util";
import { isAbsolute, resolve } from "node:path";
import { copyStoreToTemp, openStore } from "../src/graph/db.ts";
import { asOfInput, day } from "../src/graph/time.ts";
import { checkQuote, whatIfCheck, type QuoteCheck } from "../src/engine/check.ts";
import type { Ev, Verdict } from "../src/engine/types.ts";
import { COMMITTED_STORE, ROOT } from "../src/paths.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    line: { type: "string" },
    without: { type: "string" },
    "as-of": { type: "string" },
    json: { type: "boolean", default: false },
    store: { type: "string" },
  },
});

const quoteId = positionals[0] ?? "Q-DEMO";
// Read inside main(), so a date the checker cannot read is reported in one sentence.
const options = () => ({
  ...(values.line ? { line: Number(values.line) } : {}),
  ...(values["as-of"] ? { asOf: asOfInput(values["as-of"]) } : {}),
});

const SAY: Record<Verdict["recommendation"], string> = {
  CHARGE: "CHARGE",
  NO_CHARGE: "NO CHARGE",
  ASK: "ASK",
};

function evLine(e: Ev): string {
  return (
    `      "${e.quote}"\n` +
    `      ${e.source.speaker} (${e.source.side}), ${e.source.channel}, ${e.source.status}, ${day(e.at)}  [${e.source.messageId}]`
  );
}

function printVerdict(v: Verdict): void {
  console.log(`Line ${v.n}  ${v.text}`);
  console.log(`  ${SAY[v.recommendation]}  (${v.status}, ${v.committed.verdict})`);
  if (v.resolution.kind === "one") {
    const via = v.resolution.via[0]!;
    console.log(`  Matched "${via.aliasText}" -> ${v.resolution.deliverableName}  [link ${via.linkId}]`);
  }
  if (v.committed.supporting.length) {
    console.log("  Evidence:");
    for (const e of v.committed.supporting) console.log(evLine(e));
  }
  if (v.committed.conflicting.length) {
    console.log("  Conflicts with:");
    for (const e of v.committed.conflicting) console.log(evLine(e));
  }
  if (v.committed.overridden.length) {
    console.log("  Outranked:");
    for (const e of v.committed.overridden) console.log(evLine(e));
  }
  const a = v.authorised.approval;
  if (a) console.log(`  Price approved: "${a.quote}"
      ${a.speaker}, ${day(a.at)}  [${a.messageId}]`);
  if (v.question) console.log(`  Question: ${v.question}`);
  if (v.decisiveLinks.length) {
    console.log(`  Links this answer depends on (try --without <id>):`);
    for (const l of v.decisiveLinks) console.log(`    ${l.id}  ${l.label}`);
  }
  console.log("");
}

function printCheck(c: QuoteCheck): void {
  console.log(`Quote ${c.quoteId} (${day(c.quoteAt)}): ${c.title}`);
  console.log(`Checked as of ${day(c.asOf)}; store ${c.storeSha.slice(0, 12)}; engine ${c.engineVersion}\n`);
  for (const v of c.verdicts) printVerdict(v);
}

function main(): void {
  const opts = options();
  let dir: string;
  const writable = Boolean(values.without);
  if (values.store) {
    dir = isAbsolute(values.store) ? values.store : resolve(ROOT, values.store);
  } else {
    dir = writable ? copyStoreToTemp(COMMITTED_STORE, "what-if") : COMMITTED_STORE;
  }
  const store = openStore(dir, { readOnly: !writable });

  if (!values.without) {
    const c = checkQuote(store, quoteId, opts);
    if (values.json) console.log(JSON.stringify(c, null, 2));
    else printCheck(c);
    return;
  }

  const w = whatIfCheck(store, quoteId, values.without, opts);
  if (values.json) {
    console.log(JSON.stringify(w, null, 2));
    return;
  }
  console.log(`What if this link were removed?  ${w.link.id}: ${w.link.label}\n`);
  w.before.verdicts.forEach((b, i) => {
    const wo = w.without.verdicts[i]!;
    const a = w.afterRollback.verdicts[i]!;
    console.log(`Line ${b.n}  ${b.text}`);
    console.log(`  With the link:     ${SAY[b.recommendation]}`);
    console.log(`  Without the link:  ${SAY[wo.recommendation]}${wo.question ? `  (asks: ${wo.question})` : ""}`);
    console.log(`  After rollback:    ${SAY[a.recommendation]}`);
    console.log(`  Why: ${w.explanations[i]}\n`);
  });
  const same = w.before.storeSha === w.afterRollback.storeSha;
  console.log(
    same
      ? "The change was rolled back; the graph is identical to before (same store hash)."
      : "WARNING: the store hash differs after rollback.",
  );
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
