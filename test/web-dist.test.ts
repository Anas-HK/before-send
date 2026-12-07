// The committed page build must match its sources: judges run the committed
// web/dist and never build it themselves.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { webSourceHash } from "../scripts/web-source-hash.ts";

const dist = (p: string) => fileURLToPath(new URL(`../web/dist/${p}`, import.meta.url));

describe("committed page build", () => {
  it("exists", () => {
    expect(existsSync(dist("index.html"))).toBe(true);
  });
  it("ships the font licences with the font files", () => {
    for (const f of ["Atkinson-Hyperlegible-OFL.txt", "Source-Serif-4-OFL.txt"]) {
      expect(readFileSync(dist(`licenses/${f}`), "utf8")).toContain("SIL OPEN FONT LICENSE");
    }
  });
  it("was built from the current sources (run npm run build:web if this fails)", () => {
    expect(readFileSync(dist("source-hash.txt"), "utf8").trim()).toBe(webSourceHash());
  });
});
