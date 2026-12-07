// Capability checks the Monday finish line depends on, run against the pinned
// @relate/relate. Each test states the behaviour the engine code relies on.
//
// Confirmed facts (update when a test changes):
// - 1.5.0 exposes no Database/Connection close(); a writable store is released
//   only when the process exits. Every write that must be re-read happens in a
//   child process, or in a fresh temp store opened once.
import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Database, CypherDateTime } from "@relate/relate";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "bs-spike-"));
}

function dt(iso: string): CypherDateTime {
  const d = new Date(iso);
  return new CypherDateTime(
    d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), 0, 0,
  );
}

function runChild(code: string): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    cwd: process.cwd(),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe("Relate capabilities for the finish line", () => {
  it("a store written and checkpointed in one process is readable read-only in another", () => {
    const dir = tempDir();
    const p = JSON.stringify(dir);
    const w = runChild(`
      import { Database } from "@relate/relate";
      const db = Database.open(${p});
      const c = db.connect();
      c.query("CREATE (:Probe {id: 'p1'})");
      db.checkpoint();
      console.log("written");
    `);
    expect(w.stderr).toBe("");
    expect(w.stdout.trim()).toBe("written");
    const r = runChild(`
      import { Database } from "@relate/relate";
      const db = Database.open(${p}, { readOnly: true });
      const rows = db.connect().query("MATCH (n:Probe) RETURN n.id AS id").rows;
      console.log(JSON.stringify(rows));
    `);
    expect(r.stderr).toBe("");
    expect(JSON.parse(r.stdout.trim())).toEqual([{ id: "p1" }]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("a second writable open of the same store in one process is refused", () => {
    const dir = tempDir();
    Database.open(dir);
    expect(() => Database.open(dir)).toThrow();
  });

  it("full-text SEARCH over aliases joins to deliverables through NAMES", () => {
    const db = Database.open(tempDir());
    const c = db.connect();
    c.query("CREATE FULLTEXT INDEX alias_text FOR (a:Alias) ON EACH [a.text]");
    c.query(`
      CREATE (d:Deliverable {id: 'D-DASH', name: 'Clinic dashboard'})
      CREATE (a1:Alias {id: 'A1', text: 'new dashboard'})-[:NAMES {id: 'N1'}]->(d)
      CREATE (a2:Alias {id: 'A2', text: 'Proposal 19'})-[:NAMES {id: 'N2'}]->(d)
      CREATE (:Alias {id: 'A3', text: 'dashboard orphan'})
    `);
    const rows = c.query(
      `MATCH (a:Alias)-[n:NAMES]->(d:Deliverable)
       SEARCH a IN (FULLTEXT INDEX alias_text FOR $q LIMIT 20) SCORE AS score
       RETURN a.id AS alias, d.id AS deliverable, score ORDER BY score DESC`,
      { q: "dashbord~1 OR design~1" },
    ).rows;
    // The orphan alias has no NAMES edge, so the MATCH drops it.
    expect(rows.map((r) => r.alias)).toEqual(["A1"]);
    expect(rows[0]?.deliverable).toBe("D-DASH");
  });

  it("digits survive as search terms ('19' finds 'Proposal 19')", () => {
    const db = Database.open(tempDir());
    const c = db.connect();
    c.query("CREATE FULLTEXT INDEX alias_text FOR (a:Alias) ON EACH [a.text]");
    c.query("CREATE (:Alias {id: 'A2', text: 'Proposal 19'})");
    const rows = c.query(
      `CALL db.index.fulltext.queryNodes('alias_text', $q) YIELD node, score RETURN node.id AS id`,
      { q: "19" },
    ).rows;
    expect(rows).toEqual([{ id: "A2" }]);
  });

  it("a quoted multi-word phrase is refused (raw line text must never reach search)", () => {
    const db = Database.open(tempDir());
    const c = db.connect();
    c.query("CREATE FULLTEXT INDEX alias_text FOR (a:Alias) ON EACH [a.text]");
    c.query("CREATE (:Alias {id: 'A1', text: 'new dashboard'})");
    expect(() =>
      c.query(`CALL db.index.fulltext.queryNodes('alias_text', $q) YIELD node RETURN node`, {
        q: '"new dashboard"',
      }),
    ).toThrow();
  });

  it("CypherDateTime parameters compare with <=", () => {
    const db = Database.open(tempDir());
    const c = db.connect();
    c.query("CREATE (:M {id: 'jul', at: $a}), (:M {id: 'sep', at: $b})", {
      a: dt("2026-07-12T10:00:00Z"),
      b: dt("2026-09-22T10:00:00Z"),
    });
    const rows = c.query("MATCH (m:M) WHERE m.at <= $asOf RETURN m.id AS id", {
      asOf: dt("2026-08-01T00:00:00Z"),
    }).rows;
    expect(rows).toEqual([{ id: "jul" }]);
  });

  it("delete an edge inside a transaction, read the change, roll back, edge returns", () => {
    const db = Database.open(tempDir());
    const c = db.connect();
    c.query("CREATE (:Alias {id: 'A1'})-[:NAMES {id: 'N1'}]->(:Deliverable {id: 'D'})");
    const count = () =>
      c.query("MATCH ()-[n:NAMES]->() RETURN count(n) AS k").single().k;
    c.begin();
    c.query("MATCH ()-[n:NAMES {id: $id}]->() DELETE n", { id: "N1" });
    expect(count()).toBe(0);
    c.rollback();
    expect(count()).toBe(1);
  });
});
