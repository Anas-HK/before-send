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

  it("as of 10 Jun, line 2's graph holds nothing said later: no approval, no 2 Oct message, no unsent draft", () => {
    const ids = evidenceGraph(store, "D-LIST", "2026-06-10T10:02:00Z").nodes.map((n) => n.id);
    for (const later of ["PA-LIST", "M-1002", "M-0929"]) expect(ids, later).not.toContain(later);
    for (const said of ["SA-1", "SA-1-4", "M-0605", "M-0610"]) expect(ids, said).toContain(said);
  });

  it("as of 2 Oct the client's approval is in the graph", () => {
    const ids = evidenceGraph(store, "D-LIST", "2026-10-02T09:15:00Z").nodes.map((n) => n.id);
    expect(ids).toContain("PA-LIST");
    expect(ids).toContain("M-1002");
  });

  it("as of the quote's date it is the whole neighbourhood: everything was said before the quote", () => {
    for (const item of ["D-DASH", "D-LIST", "D-WA"]) {
      expect(evidenceGraph(store, item, "2026-10-05T10:00:00Z")).toEqual(evidenceGraph(store, item));
    }
  });

  it("a name that is not in use yet is not drawn", () => {
    const before = evidenceGraph(store, "D-DASH", "2026-09-19T23:59:59Z");
    expect(before.links.map((l) => l.id)).not.toContain("NAMES-new-dashboard");
    expect(before.nodes.map((n) => n.id)).not.toContain("M-0922");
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
