// The browser build replaces two Node.js pieces the engine touches: SHA-256
// (for the store hash) and Relate's datetime class. Both must behave exactly
// like the originals, or the browser's store hash and answers would differ.
import { describe, it, expect } from "vitest";
import { createHash as nodeHash } from "node:crypto";
import { createHash as shimHash } from "../web/src/static/crypto-shim.ts";
import { CypherDateTime as Shim } from "../web/src/static/relate-shim.ts";
import { CypherDateTime } from "@relate/relate";

describe("browser shims", () => {
  it("SHA-256 matches node:crypto, across block boundaries and non-ASCII text", () => {
    const inputs = ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "x".repeat(1000), "Brightsmile — café ✓", JSON.stringify({ k: [1, 2, 3] })];
    for (const s of inputs) {
      expect(shimHash("sha256").update(s).digest("hex"), JSON.stringify(s.slice(0, 20))).toBe(
        nodeHash("sha256").update(s).digest("hex"),
      );
    }
  });

  it("the datetime stand-in carries the same fields as Relate's", () => {
    const a = new Shim(2026, 7, 12, 16, 40, 0, 0, 0);
    const b = new CypherDateTime(2026, 7, 12, 16, 40, 0, 0, 0);
    for (const k of ["year", "month", "day", "hour", "minute", "second", "offsetSeconds"] as const) {
      expect(Number(a[k]), k).toBe(Number(b[k]));
    }
  });
});
