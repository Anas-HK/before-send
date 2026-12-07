// The store the engine runs on. Two implementations share it: the Node.js
// store over embedded Relate (db.ts, @relate/relate) and the browser store
// over Relate compiled to WebAssembly (browser-store.ts, @relate/relate-wasm).
// The engine only ever sees this interface, so both run the same queries.

export type Params = { [name: string]: unknown };

export type Row = { [column: string]: unknown };

/** The unique nodes and relationships a result carries (Relate's result.graph()). */
export interface StoreGraph {
  nodes: { elementId: string; labels: string[]; properties: { [key: string]: unknown } }[];
  relationships: {
    elementId: string;
    type: string;
    startElementId: string;
    endElementId: string;
    properties: { [key: string]: unknown };
  }[];
}

export interface Store {
  readonly dir: string;
  readonly readOnly: boolean;
  run(cypher: string, params?: Params): Row[];
  /** Run a statement and return the unique nodes and relationships its rows carry. */
  graph(cypher: string, params?: Params): StoreGraph;
  /** Run a statement and return its mutation counters as well as its rows. */
  exec(cypher: string, params?: Params): { rows: Row[]; relationshipsDeleted: number };
  /**
   * Delete one relationship (by its stable `id` property), run `fn` against
   * the changed graph, then put the graph back exactly as it was.
   */
  whatIf<T>(linkId: string, fn: () => T): T;
  checkpoint(): void;
}
