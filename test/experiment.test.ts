// The committed edge-removal results must be exactly what the experiment
// produces from the committed store, and no removal may produce an
// unauthorised CHARGE.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { copyStoreToTemp, openStore } from "../src/graph/db.ts";
import { experimentMarkdown, runEdgeRemoval } from "../src/engine/experiment.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

const results = (f: string) => readFileSync(fileURLToPath(new URL(`../results/${f}`, import.meta.url)), "utf8");

describe("edge-removal experiment", () => {
  const live = runEdgeRemoval(openStore(copyStoreToTemp(COMMITTED_STORE, "exp-test")), "Q-DEMO");

  it("reproduces the committed results exactly", () => {
    expect(JSON.parse(results("edge-removal.json"))).toEqual(JSON.parse(JSON.stringify(live)));
    expect(results("edge-removal.md")).toBe(experimentMarkdown(live));
  });

  it("on this store, losing any one link never produces a new confident answer, only ASK", () => {
    // Measured on the committed demo store (stated in the README), not a
    // general law: removing conflicting evidence elsewhere could legitimately
    // settle a line.
    expect(live.rows.filter((r) => r.change === "to CHARGE" || r.change === "to NO_CHARGE")).toEqual([]);
  });

  it("never produces a CHARGE without priced or affirmed new work and an approved price", () => {
    expect(live.chargeAfterRemovalAlwaysAuthorised).toBe(true);
    expect(live.rows.filter((r) => r.change === "to CHARGE")).toEqual([]);
  });

  it("explains every change in a plain sentence, never as a list of rule ids", () => {
    const raw = live.rows.filter((r) => /Rules before:/.test(r.why));
    expect(raw.map((r) => r.linkId)).toEqual([]);
    const approval = live.rows.find((r) => r.line === 2 && r.linkId === "BY-M-1002")!;
    expect(approval.why).toContain('"Approved, go ahead with the listing editing for USD 250."');
    expect(approval.why).toContain("there is no approved price");
  });

  it("removes every link in each line's evidence neighbourhood, not only the decisive ones", () => {
    const line1 = live.rows.filter((r) => r.line === 1).map((r) => r.linkId);
    expect(line1).toContain("NAMES-proposal-19");
    expect(line1).toContain("ABOUT-C-DASH-QUOTE-IT");
  });
});
