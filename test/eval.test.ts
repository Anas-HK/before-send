// The published comparison must be reproducible offline: the committed
// results are exactly what the scorer makes from the committed sanitized
// runs, and the committed transcripts are exactly what the story renders to.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { markdown, score } from "../eval/score.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("agent comparison", () => {
  const runs = readdirSync(join(ROOT, "eval", "runs"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(read(`eval/runs/${f}`)));

  it("has three valid runs per arm, and every checker-arm run really called the checker", () => {
    for (const arm of ["A", "C"]) {
      const rs = runs.filter((r) => r.arm === arm);
      expect(rs).toHaveLength(3);
      expect(rs.every((r) => r.valid)).toBe(true);
    }
    expect(runs.filter((r) => r.arm === "C").every((r) => r.successfulCheckerCalls > 0)).toBe(true);
    // Each checker-arm run checked the whole quote in one successful call, and
    // every run answered each of the three lines exactly once.
    expect(runs.filter((r) => r.arm === "C").every((r) => r.wholeQuoteChecks >= 1)).toBe(true);
    expect(runs.every((r) => r.oneAnswerPerLine)).toBe(true);
    expect(runs.filter((r) => r.arm === "A").every((r) => r.successfulCheckerCalls === 0)).toBe(true);
  });

  it("the committed results are exactly what the scorer produces", () => {
    const scored = score(runs);
    expect(JSON.parse(read("results/agent-comparison.json"))).toEqual(JSON.parse(JSON.stringify(scored)));
    expect(read("results/agent-comparison.md")).toBe(markdown(scored));
  });

  it("published runs carry no local paths", () => {
    for (const f of readdirSync(join(ROOT, "eval", "runs"))) {
      expect(read(`eval/runs/${f}`)).not.toMatch(/[A-Z]:\\|Users[\\/]|\/home\//);
    }
  });

  it("the committed transcripts are exactly what the story renders to", () => {
    const before = readdirSync(join(ROOT, "eval", "transcripts")).map((f) => [f, read(`eval/transcripts/${f}`)]);
    const r = spawnSync(process.execPath, ["--import", "tsx", "eval/build-transcripts.ts"], { cwd: ROOT, encoding: "utf8" });
    expect(r.stderr).toBe("");
    const after = readdirSync(join(ROOT, "eval", "transcripts")).map((f) => [f, read(`eval/transcripts/${f}`)]);
    expect(after).toEqual(before);
  });
});
