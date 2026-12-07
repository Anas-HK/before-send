// Capability checks behind the finish line. The store format test decides
// whether the committed store is readable JSON or binary Parquet.
import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Database } from "@relate/relate";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "bs-spike2-"));
}

describe("more Relate capabilities", () => {
  it("RELATE_SNAPSHOT_FORMAT=json writes graph.json from Node", () => {
    const dir = tempDir();
    const r = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { Database } from "@relate/relate";
         const db = Database.open(${JSON.stringify(dir)});
         db.connect().query("CREATE (:Probe {id: 'p1'})");
         db.checkpoint();`,
      ],
      { encoding: "utf8", env: { ...process.env, RELATE_SNAPSHOT_FORMAT: "json" } },
    );
    expect(r.stderr).toBe("");
    const files = readdirSync(dir);
    // Recorded either way; the assertion documents what 1.5.0 does on Node.
    console.log("JSON codec store files:", files.join(", "));
    expect(existsSync(join(dir, "graph.json"))).toBe(true);
  });

  it("EXISTS subquery, UNION, and collect of maps", () => {
    const c = Database.open(tempDir()).connect();
    c.query("CREATE (:A {id: 'a1'})-[:R]->(:B {id: 'b1'}), (:A {id: 'a2'})");
    expect(
      c.query("MATCH (a:A) WHERE NOT EXISTS { (a)-[:R]->() } RETURN a.id AS id").rows,
    ).toEqual([{ id: "a2" }]);
    expect(c.query("RETURN 1 AS x UNION RETURN 2 AS x").rows).toHaveLength(2);
    expect(c.query("MATCH (a:A) RETURN collect({k: a.id}) AS m").single().m).toEqual(
      expect.arrayContaining([{ k: "a1" }, { k: "a2" }]),
    );
  });

  it("a read-only open works beside the writer in the same process", () => {
    const dir = tempDir();
    const w = Database.open(dir);
    w.connect().query("CREATE (:P {id: 'x'})");
    w.checkpoint();
    const r = Database.open(dir, { readOnly: true });
    expect(r.connect().query("MATCH (p:P) RETURN p.id AS id").rows).toEqual([{ id: "x" }]);
  });

  it("result.graph() returns de-duplicated nodes and relationships", () => {
    const c = Database.open(tempDir()).connect();
    c.query("CREATE (:A {id: 'a'})-[:R {id: 'r1'}]->(:B {id: 'b'})");
    const g = c.query("MATCH p = (a)-[r]->(b) RETURN a, r, b, p").graph();
    expect(g.nodes).toHaveLength(2);
    expect(g.relationships).toHaveLength(1);
    expect(g.relationships[0]?.properties.id).toBe("r1");
  });
});
