// npm run query -- "<cypher>"   Run any read query against the committed
// store, opened read-only, and print the rows as a table.
// First: refuse an unsupported machine before Relate's native library loads.
import "../src/preflight.ts";
import { CypherDateTime } from "@relate/relate";
import { openStore } from "../src/graph/db.ts";
import { iso } from "../src/graph/time.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

const cypher = process.argv.slice(2).join(" ").trim();
if (!cypher) {
  console.error('Usage: npm run query -- "MATCH (a:Alias)-[n:NAMES]->(d:Deliverable) RETURN a.text, d.name"');
  process.exit(2);
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof CypherDateTime) return iso(v);
  if (typeof v === "object") {
    const o = v as { kind?: string; labels?: string[]; type?: string; properties?: Record<string, unknown> };
    if (o.kind === "node") return `(${(o.labels ?? []).join(":")} ${String(o.properties?.id ?? "")})`;
    if (o.kind === "relationship") return `[${o.type} ${String(o.properties?.id ?? "")}]`;
    return JSON.stringify(v, (_k, x) => (x instanceof CypherDateTime ? iso(x) : typeof x === "bigint" ? x.toString() : x));
  }
  return String(v);
}

try {
  const rows = openStore(COMMITTED_STORE, { readOnly: true }).run(cypher);
  if (rows.length === 0) {
    console.log("(no rows)");
  } else {
    const cols = Object.keys(rows[0]!);
    const table = rows.map((r) => cols.map((c) => cell(r[c]).replace(/\s+/g, " ")));
    const width = cols.map((c, i) => Math.min(70, Math.max(c.length, ...table.map((t) => t[i]!.length))));
    const fit = (s: string, w: number) => (s.length > w ? `${s.slice(0, w - 3)}...` : s.padEnd(w));
    console.log(cols.map((c, i) => fit(c, width[i]!)).join("  "));
    console.log(width.map((w) => "-".repeat(w)).join("  "));
    for (const t of table) console.log(t.map((s, i) => fit(s, width[i]!)).join("  "));
    console.log(`(${rows.length} row${rows.length === 1 ? "" : "s"})`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
