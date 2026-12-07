// A store as plain JSON, and that JSON loaded into Relate compiled to
// WebAssembly. The browser build ships the committed store this way: the
// schema (constraints and full-text indexes), then every node and link with
// its properties, datetimes carried as ISO text and marked as datetimes.
// The browser checks the loaded graph against the committed store hash.
import { CypherDateTime } from "@relate/relate";
import { SCHEMA } from "./schema.ts";
import { iso } from "./time.ts";
import type { WasmDb } from "./browser-store.ts";
import type { Store } from "./store.ts";

export interface SnapshotEntity {
  props: { [key: string]: unknown };
  /** Datetime properties, as ISO text. */
  dates: { [key: string]: string };
}

export interface Snapshot {
  schema: string[];
  nodes: (SnapshotEntity & { labels: string[] })[];
  links: (SnapshotEntity & { type: string; from: string; to: string })[];
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function split(props: { [key: string]: unknown }): SnapshotEntity {
  const out: SnapshotEntity = { props: {}, dates: {} };
  for (const [k, v] of Object.entries(props)) {
    if (v instanceof CypherDateTime) out.dates[k] = iso(v);
    else if (typeof v === "bigint") throw new Error(`Property ${k} is too large an integer for JSON`);
    else out.props[k] = v;
  }
  return out;
}

export function exportSnapshot(store: Store): Snapshot {
  const nodes = store
    .run("MATCH (n) RETURN labels(n) AS labels, properties(n) AS props")
    .map((r) => ({ labels: [...(r.labels as string[])].sort(), ...split(r.props as { [k: string]: unknown }) }))
    .sort((a, b) => String(a.props.id).localeCompare(String(b.props.id)));
  const links = store
    .run("MATCH (a)-[l]->(b) RETURN type(l) AS type, properties(l) AS props, a.id AS from, b.id AS to")
    .map((r) => ({
      type: r.type as string,
      from: r.from as string,
      to: r.to as string,
      ...split(r.props as { [k: string]: unknown }),
    }))
    .sort((a, b) => String(a.props.id).localeCompare(String(b.props.id)));
  return { schema: [...SCHEMA], nodes, links };
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of items) out.set(key(t), [...(out.get(key(t)) ?? []), t]);
  return out;
}

/** Load a snapshot into an empty WebAssembly Relate database. */
export function loadSnapshot(db: WasmDb, snap: Snapshot): void {
  const run = (cypher: string, params?: object) => {
    const env = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null)) as {
      stats: { [k: string]: number };
      error: string | null;
    };
    if (env.error) throw new Error(`${env.error}\nin: ${cypher}`);
    return env.stats;
  };
  const names = (list: string[]) => {
    for (const n of list) if (!NAME.test(n)) throw new Error(`"${n}" is not a plain label, type or property name`);
    return list;
  };
  const dateSets = (v: string, keys: string[]) => keys.map((k) => `${v}.${k} = datetime(r.dates.${k})`);

  for (const statement of snap.schema) run(statement);

  let nodes = 0;
  for (const rows of groupBy(snap.nodes, (n) => `${n.labels.join(":")}|${Object.keys(n.dates).sort().join(",")}`).values()) {
    const labels = names(rows[0]!.labels);
    const keys = names(Object.keys(rows[0]!.dates).sort());
    nodes += run(`UNWIND $rows AS r CREATE (n:${labels.join(":")}) SET ${["n = r.props", ...dateSets("n", keys)].join(", ")}`, {
      rows: rows.map(({ props, dates }) => ({ props, dates })),
    }).nodes_created ?? 0;
  }
  let links = 0;
  for (const rows of groupBy(snap.links, (l) => `${l.type}|${Object.keys(l.dates).sort().join(",")}`).values()) {
    const [type] = names([rows[0]!.type]);
    const keys = names(Object.keys(rows[0]!.dates).sort());
    links += run(
      `UNWIND $rows AS r MATCH (a {id: r.from}), (b {id: r.to})
       CREATE (a)-[l:${type}]->(b) SET ${["l = r.props", ...dateSets("l", keys)].join(", ")}`,
      { rows: rows.map(({ from, to, props, dates }) => ({ from, to, props, dates })) },
    ).relationships_created ?? 0;
  }
  if (nodes !== snap.nodes.length || links !== snap.links.length) {
    throw new Error(
      `Loaded ${nodes} of ${snap.nodes.length} nodes and ${links} of ${snap.links.length} links; the snapshot did not load whole.`,
    );
  }
}
