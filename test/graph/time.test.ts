// "As of" input from people: a plain day means the end of that day, UTC.
import { describe, it, expect } from "vitest";
import { asOfInput } from "../../src/graph/time.ts";

describe("as-of input", () => {
  it("reads a plain day as the end of that day", () => {
    expect(asOfInput("2026-09-01")).toBe("2026-09-01T23:59:59Z");
  });
  it("keeps a full UTC timestamp as it is", () => {
    expect(asOfInput("2026-07-12T16:40:00Z")).toBe("2026-07-12T16:40:00Z");
  });
  it("refuses anything else with the two accepted forms", () => {
    expect(() => asOfInput("1 Sep")).toThrow("2026-09-01 or 2026-09-01T16:40:00Z");
  });
});
