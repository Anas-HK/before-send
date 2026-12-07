// Monday's finish line (Anas, 7 Dec): from a tiny Relate store, the real CLI
// must return NO CHARGE for the dashboard line with the exact July promise,
// ASK when the "new dashboard" name link is removed, and NO CHARGE again after
// the rollback. A fuzzy match on "dashboard" must not bypass the removed link.
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "@relate/relate";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function run(args: string[]) {
  const r = spawnSync(process.execPath, ["--import", "tsx", ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function npmCheck(args: string[]) {
  // The literal npm script a judge would use. A shell resolves npm.cmd on
  // Windows; every argument here is a test-controlled id or temp path.
  const command = ["npm", "run", "--silent", "check", "--", ...args.map((a) => JSON.stringify(a))].join(" ");
  const r = spawnSync(command, { cwd: ROOT, encoding: "utf8", shell: true });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Read-only dump hash, from a separate handle (writers have exited). */
function shaOf(store: string): string {
  const r = run(["scripts/store-sha.ts", "--store", store]);
  expect(r.stderr).toBe("");
  return r.stdout.trim();
}

let store = "";

beforeAll(() => {
  const base = mkdtempSync(join(tmpdir(), "bs-finish-"));
  store = join(base, "tiny-store");
  const r = run(["scripts/seed.ts", "--source", "data/tiny", "--out", store]);
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
});

describe("finish line: Apply the new dashboard design", () => {
  it("(a) the plain check says NO CHARGE and shows the exact 12 Jul promise", () => {
    const r = npmCheck(["Q-DEMO", "--line", "1", "--store", store]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("NO CHARGE");
    expect(r.stdout).toContain("tweaks to the final design are on us");
    expect(r.stdout).toContain("2026-07-12");
    expect(r.stdout).toContain("M-0712");
    expect(r.stdout).toContain('"new dashboard"');
  });

  it("(b, c) without the name link it says ASK; after the rollback it says NO CHARGE again", () => {
    const before = shaOf(store);
    const r = run([
      "scripts/check.ts", "Q-DEMO", "--line", "1", "--store", store,
      "--without", "NAMES-new-dashboard", "--json",
    ]);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    const [b] = out.before.verdicts;
    const [w] = out.without.verdicts;
    const [a] = out.afterRollback.verdicts;

    expect(b.recommendation).toBe("NO_CHARGE");
    expect(b.resolution.kind).toBe("one");

    expect(w.recommendation).toBe("ASK");
    expect(w.resolution.kind).not.toBe("one");
    expect(w.question).toContain("Clinic dashboard");
    expect(w.question).toContain("new dashboard");
    expect(out.explanations[0]).toContain("tweaks to the final design are on us");

    expect(a.recommendation).toBe("NO_CHARGE");
    expect(out.afterRollback.storeSha).toBe(out.before.storeSha);

    // A separate read-only handle sees the link still there and the same graph.
    const db = Database.open(store, { readOnly: true });
    const k = db
      .connect()
      .query("MATCH ()-[l:NAMES {id: 'NAMES-new-dashboard'}]->() RETURN count(l) AS k")
      .single().k;
    expect(k).toBe(1);
    expect(shaOf(store)).toBe(before);

    // And the plain CLI answer is NO CHARGE again.
    const again = run(["scripts/check.ts", "Q-DEMO", "--line", "1", "--store", store, "--json"]);
    expect(JSON.parse(again.stdout).verdicts[0].recommendation).toBe("NO_CHARGE");
  });

  it("(d) with the 'new dashboard' alias deleted outright, fuzzy 'dashboard' does not resolve the line", () => {
    const base = mkdtempSync(join(tmpdir(), "bs-noalias-"));
    const copy = join(base, "store");
    cpSync(store, copy, { recursive: true });
    const del = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { Database } from "@relate/relate";
         const c = Database.open(${JSON.stringify(copy)}).connect();
         const r = c.query("MATCH (a:Alias {id: 'A-DASH-NEW'}) DETACH DELETE a");
         console.log(r.stats.nodes_deleted);`,
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(del.stdout.trim()).toBe("1");
    const r = run(["scripts/check.ts", "Q-DEMO", "--line", "1", "--store", copy, "--json"]);
    expect(r.stderr).toBe("");
    const [v] = JSON.parse(r.stdout).verdicts;
    expect(v.recommendation).toBe("ASK");
    expect(v.resolution.kind).toBe("none");
    expect(v.resolution.candidates.map((c: { deliverableName: string }) => c.deliverableName)).toContain(
      "Clinic dashboard",
    );
  });
});
