// A canonical dump of the whole graph: every node and relationship by its
// stable id, sorted, with sorted keys. STORE_SHA is the hash of this dump,
// never of file bytes, so it survives checkouts and line-ending conversion.
import { createHash } from "node:crypto";
import { CypherDateTime } from "@relate/relate";
import type { Store } from "./store.ts";
import { iso } from "./time.ts";

function canon(v: unknown): unknown {
  if (v instanceof CypherDateTime) return iso(v);
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = canon((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

export function dumpStore(store: Store): { nodes: unknown[]; links: unknown[] } {
  const nodes = store
    .run("MATCH (n) RETURN labels(n) AS labels, properties(n) AS props")
    .map((r) => canon({ labels: [...(r.labels as string[])].sort(), props: r.props }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const links = store
    .run(
      "MATCH (a)-[l]->(b) RETURN type(l) AS type, properties(l) AS props, a.id AS from, b.id AS to",
    )
    .map((r) => canon(r))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { nodes, links };
}

export function storeSha(store: Store): string {
  return createHash("sha256").update(JSON.stringify(dumpStore(store))).digest("hex");
}
