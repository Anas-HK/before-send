// The engine's store over Relate compiled to WebAssembly (@relate/relate-wasm),
// used by the browser build. The engine runs the same statements as on the
// Node.js store; the two differences between the engines are handled here.
//
// 1. Parameters travel as JSON, which has no datetime type. A datetime
//    parameter is sent as its ISO text and the statement reads it through
//    datetime(), so the comparison is still datetime against datetime.
// 2. The WebAssembly engine has no explicit transactions. A what-if deletes
//    the link, runs the check, then creates the identical link again (same
//    type, ends and properties) and proves the graph is unchanged: the store
//    hash before and after must match, or the call fails.
import { CypherDateTime } from "@relate/relate";
import { storeSha } from "./dump.ts";
import { iso } from "./time.ts";
import type { Params, Row, Store, StoreGraph } from "./store.ts";

/** The part of @relate/relate-wasm's RelateDb this store uses. */
export interface WasmDb {
  execute(query: string, paramsJson?: string | null): string;
}

interface Envelope {
  rows: Row[];
  stats: { [counter: string]: number };
  error: string | null;
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function encode(cypher: string, params: Params): { text: string; json: string } {
  let text = cypher;
  const out: { [k: string]: unknown } = {};
  for (const [k, v] of Object.entries(params)) {
    if (v instanceof CypherDateTime) {
      if (!NAME.test(k)) throw new Error(`Parameter name "${k}" is not a plain name`);
      out[k] = iso(v);
      text = text.replace(new RegExp(`\\$${k}\\b`, "g"), `datetime($${k})`);
    } else {
      if (JSON.stringify(v, (_key, x) => (x instanceof CypherDateTime ? "\u0000dt" : x))?.includes("\u0000dt")) {
        throw new Error(`Parameter "${k}" holds a datetime inside a list or map; pass it as its own parameter`);
      }
      out[k] = v;
    }
  }
  return { text, json: JSON.stringify(out) };
}

type WireNode = { kind: "node"; id: number; labels: string[]; properties: { [k: string]: unknown } };
type WireRel = {
  kind: "relationship";
  id: number;
  type: string;
  start_node: number;
  end_node: number;
  properties: { [k: string]: unknown };
};

export function browserStore(db: WasmDb, label = "browser"): Store {
  const call = (cypher: string, params: Params = {}): Envelope => {
    const { text, json } = encode(cypher, params);
    const env = JSON.parse(db.execute(text, json)) as Envelope;
    if (env.error) throw new Error(env.error);
    return env;
  };

  const store: Store = {
    dir: label,
    readOnly: false,
    run: (cypher, params) => call(cypher, params).rows,
    exec: (cypher, params) => {
      const env = call(cypher, params);
      return { rows: env.rows, relationshipsDeleted: env.stats.relationships_deleted ?? 0 };
    },
    graph(cypher, params): StoreGraph {
      const nodes = new Map<string, StoreGraph["nodes"][number]>();
      const rels = new Map<string, StoreGraph["relationships"][number]>();
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) return v.forEach(walk);
        if (!v || typeof v !== "object") return;
        const e = v as WireNode | WireRel;
        if (e.kind === "node") {
          const key = `n${e.id}`;
          if (!nodes.has(key)) nodes.set(key, { elementId: key, labels: e.labels, properties: e.properties });
        } else if (e.kind === "relationship") {
          const key = `r${e.id}`;
          if (!rels.has(key)) {
            rels.set(key, {
              elementId: key,
              type: e.type,
              startElementId: `n${e.start_node}`,
              endElementId: `n${e.end_node}`,
              properties: e.properties,
            });
          }
        } else {
          Object.values(v).forEach(walk);
        }
      };
      call(cypher, params).rows.forEach((row) => Object.values(row).forEach(walk));
      return { nodes: [...nodes.values()], relationships: [...rels.values()] };
    },
    whatIf<T>(linkId: string, fn: () => T): T {
      const found = call(
        `MATCH (a)-[l]->(b) WHERE l.id = $id
         RETURN a.id AS from, b.id AS to, type(l) AS type, properties(l) AS props`,
        { id: linkId },
      ).rows;
      if (found.length !== 1) throw new Error(`No link with id "${linkId}" in this store.`);
      const link = found[0] as { from: string; to: string; type: string; props: { [k: string]: unknown } };
      if (!NAME.test(link.type) || !Object.keys(link.props).every((k) => NAME.test(k))) {
        throw new Error(`Link ${linkId} has a type or property name this store cannot restore`);
      }
      const before = storeSha(store);
      if (call("MATCH ()-[l]->() WHERE l.id = $id DELETE l", { id: linkId }).stats.relationships_deleted !== 1) {
        throw new Error(`No link with id "${linkId}" in this store.`);
      }
      try {
        return fn();
      } finally {
        // Datetimes come back from the engine as ISO text: restore their type.
        const sets = Object.entries(link.props).map(([k, v]) =>
          typeof v === "string" && ISO_UTC.test(v) ? `l.${k} = datetime($p.${k})` : `l.${k} = $p.${k}`,
        );
        call(
          `MATCH (a {id: $from}), (b {id: $to}) CREATE (a)-[l:${link.type}]->(b)${sets.length ? ` SET ${sets.join(", ")}` : ""}`,
          { from: link.from, to: link.to, p: link.props },
        );
        if (storeSha(store) !== before) throw new Error(`Restoring link ${linkId} did not give back the same graph`);
      }
    },
    checkpoint: () => undefined,
  };
  return store;
}
