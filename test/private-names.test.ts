// The privacy scanner must find a name wherever one could hide: inside files
// .gitattributes marks binary (the committed store holds every message), in
// commit messages and in file names. These checks use strings known to be in
// the repository as stand-ins for real names.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function scan(names: string[], args: string[]) {
  const list = join(mkdtempSync(join(tmpdir(), "bs-names-")), "list.txt");
  writeFileSync(list, names.join("\n") + "\n");
  const r = spawnSync(process.execPath, ["scripts/check-private-names.mjs", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, BANNED_NAMES_FILE: list },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe("private-names scanner", () => {
  it("reads the committed store as text, although .gitattributes marks it binary", () => {
    const r = scan(["Clinic dashboard"], ["--history"]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("data/store/graph.json");
  });

  it("reads the built page as text", () => {
    const r = scan(["Show every link around"], []);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/web\/dist\/assets\/index-[^:]+\.js/);
  });

  it("checks commit messages", () => {
    const r = scan(["rolled-back what-if"], ["--history"]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("commit message:");
  });

  it("checks every file name ever committed", () => {
    const r = scan(["finish-line-capabilities"], ["--history"]);
    expect(r.out).toContain("file name: spike/finish-line-capabilities.test.ts");
  });

  it("passes when nothing matches, and never prints the matched text", () => {
    // Built at run time, so this string never appears in any committed file.
    const absent = ["zz", "absent", String(process.pid), String(Date.now())].join("-");
    expect(scan([absent], ["--history"]).status).toBe(0);
    const r = scan(["Clinic dashboard"], []);
    expect(r.out).not.toContain("Clinic dashboard");
  });
});
