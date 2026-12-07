import { describe, it, expect } from "vitest";
import { olderThan, preflightProblem } from "../src/preflight.ts";

describe("start-up checks", () => {
  it("compares glibc versions numerically", () => {
    expect(olderThan("2.36", "2.39")).toBe(true);
    expect(olderThan("2.39", "2.39")).toBe(false);
    expect(olderThan("2.41", "2.39")).toBe(false);
    expect(olderThan("2.4", "2.39")).toBe(true);
  });
  it("explains an old Linux in one sentence", () => {
    const p = preflightProblem({ node: "22.23.5", platform: "linux", arch: "x64", glibc: "2.36" });
    expect(p).toContain("needs glibc 2.39 or newer");
    expect(p).toContain("this system has glibc 2.36");
  });
  it("accepts Ubuntu 24.04, macOS and Windows", () => {
    expect(preflightProblem({ node: "22.23.5", platform: "linux", arch: "x64", glibc: "2.39" })).toBeNull();
    expect(preflightProblem({ node: "22.12.0", platform: "darwin", arch: "arm64" })).toBeNull();
    expect(preflightProblem({ node: "24.22.1", platform: "win32", arch: "x64" })).toBeNull();
  });
  it("refuses Node.js older than 22", () => {
    expect(preflightProblem({ node: "20.19.0", platform: "darwin", arch: "arm64" })).toContain("Node.js 22 or newer");
  });
});
