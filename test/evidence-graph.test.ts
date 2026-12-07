// The evidence graph the page draws: every name, commitment, source, clause,
// condition and approval around an item, collected by ONE Relate query whose
// result.graph() de-duplicates the nodes and links.
import { describe, it, expect, beforeAll, vi } from "vitest";
import { openStore, type Store } from "../src/graph/db.ts";
import { evidenceGraph } from "../src/engine/evidence-graph.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

let store: Store;

beforeAll(() => {
  store = openStore(COMMITTED_STORE, { readOnly: true });
});

describe("evidence graph", () => {
  for (const item of ["D-DASH", "D-LIST", "D-WA"]) {
    it(`for ${item} holds the same nodes and links as recorded`, async () => {
      await expect(JSON.stringify(evidenceGraph(store, item), null, 2) + "\n").toMatchFileSnapshot(
        `./__snapshots__/evidence-graph-${item}.json`,
      );
    });
  }

  it("comes from one Relate query, read through result.graph()", () => {
    const graph = vi.spyOn(store, "graph");
    const run = vi.spyOn(store, "run");
    evidenceGraph(store, "D-DASH");
    expect(graph).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    graph.mockRestore();
    run.mockRestore();
  });

  it("every link joins two nodes of the graph, by their stable ids", () => {
    const g = evidenceGraph(store, "D-LIST");
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const l of g.links) {
      expect(ids.has(l.from), `${l.id} from ${l.from}`).toBe(true);
      expect(ids.has(l.to), `${l.id} to ${l.to}`).toBe(true);
    }
  });
});
