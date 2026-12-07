// Store access. Relate's Node API is synchronous, so one connection per
// process needs no queue: Node runs one call at a time, and no other request
// can run between begin() and rollback() inside whatIf().
//
// @relate/relate 1.5.0 exposes no close(); a writable store is released only
// when the process exits. Hence: one writable open per store per process.
import { Database, type Connection, type ParamValue, type ResultGraph, type Row } from "@relate/relate";
import { cpSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { TMP } from "../paths.ts";

export type Params = { [name: string]: ParamValue };

export interface Store {
  readonly dir: string;
  readonly readOnly: boolean;
  run(cypher: string, params?: Params): Row[];
  /** Run a statement and return the unique nodes and relationships its rows carry (Relate's result.graph()). */
  graph(cypher: string, params?: Params): ResultGraph;
  /** Run a statement and return its mutation counters as well as its rows. */
  exec(cypher: string, params?: Params): { rows: Row[]; relationshipsDeleted: number };
  /**
   * Delete one relationship (by its stable `id` property) inside a
   * transaction, run `fn` against the changed graph, then roll back.
   * Nothing persists.
   */
  whatIf<T>(linkId: string, fn: () => T): T;
  checkpoint(): void;
}

export function openStore(dir: string, opts: { readOnly?: boolean } = {}): Store {
  const readOnly = opts.readOnly ?? false;
  if (readOnly && !existsSync(dir)) {
    throw new Error(`No store at ${dir}. Build it with: npm run seed`);
  }
  let db: Database;
  try {
    db = Database.open(dir, { readOnly });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Could not open the store at ${dir}${readOnly ? " (read-only)" : ""}: ${msg}\n` +
        "If another before-send process is running on this store, stop it first.\n" +
        "If the store's .relate.lock files are missing, restore them with: git checkout -- data/store",
    );
  }
  const conn: Connection = db.connect();
  const store: Store = {
    dir,
    readOnly,
    run: (cypher, params = {}) => conn.query(cypher, params).rows,
    graph: (cypher, params = {}) => conn.query(cypher, params).graph(),
    exec: (cypher, params = {}) => {
      const r = conn.query(cypher, params);
      return { rows: r.rows, relationshipsDeleted: r.stats.relationships_deleted };
    },
    whatIf<T>(linkId: string, fn: () => T): T {
      if (readOnly) throw new Error("A what-if needs a writable store copy.");
      conn.begin();
      try {
        const r = conn.query("MATCH ()-[l]->() WHERE l.id = $id DELETE l", { id: linkId });
        if (r.stats.relationships_deleted !== 1) {
          throw new Error(`No link with id "${linkId}" in this store.`);
        }
        return fn();
      } finally {
        conn.rollback();
      }
    },
    checkpoint: () => db.checkpoint(),
  };
  return store;
}

/** Copy a store directory to a fresh temp folder and return the copy's path. */
export function copyStoreToTemp(from: string, label = "store"): string {
  if (!existsSync(from)) throw new Error(`No store at ${from}. Build it with: npm run seed`);
  mkdirSync(TMP, { recursive: true });
  const to = mkdtempSync(join(TMP, `${label}-`));
  cpSync(from, to, { recursive: true });
  return to;
}
