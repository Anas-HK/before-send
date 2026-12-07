// A price approval authorizes only the work the client named, and only the
// price the client approved. Anything else is a question, never a charge.
import { describe, it, expect } from "vitest";
import { approvalMisfit, coversWork, statedPrice } from "../../src/engine/text.ts";

describe("the work an approval names", () => {
  it("is covered when every word of it appears in the line, in any form", () => {
    expect(coversWork("listing editing", "Let staff publish edits to the Google listing")).toBe(true);
    expect(coversWork("listing editing", "Let staff edit the Google listing hours")).toBe(true);
  });
  it("is not covered by other work on the same item", () => {
    expect(coversWork("listing editing", "Permanently delete the Google listing")).toBe(false);
    expect(coversWork("listing editing", "Google listing photo upload")).toBe(false);
  });
  it("an approval that names no work covers nothing", () => {
    expect(coversWork("", "Let staff publish edits to the Google listing")).toBe(false);
  });
});

describe("a price stated in a line", () => {
  it("is read in the common forms", () => {
    expect(statedPrice("Publish edits to the Google listing for USD 2500")).toEqual({ currency: "USD", amount: 2500 });
    expect(statedPrice("Listing edits, USD 2,500.00")).toEqual({ currency: "USD", amount: 2500 });
    expect(statedPrice("Listing edits for $250")).toEqual({ currency: "USD", amount: 250 });
    expect(statedPrice("Listing edits 250 EUR")).toEqual({ currency: "EUR", amount: 250 });
  });
  it("is absent when the line names none (hours are not a price)", () => {
    expect(statedPrice("Let staff publish edits to the Google listing")).toBeNull();
    expect(statedPrice("Design v4 tweaks, 6 hours")).toBeNull();
  });
});

describe("whether an approval fits a line", () => {
  const approval = { work: "listing editing", amount: 250, currency: "USD" };
  it("fits the work it names with no price stated", () => {
    expect(approvalMisfit("Let staff publish edits to the Google listing", approval)).toBeNull();
  });
  it("fits the same work at the same price", () => {
    expect(approvalMisfit("Publish edits to the Google listing for USD 250", approval)).toBeNull();
  });
  it("does not fit other work", () => {
    expect(approvalMisfit("Permanently delete the Google listing", approval)).toEqual({ kind: "work" });
  });
  it("does not fit another price", () => {
    expect(approvalMisfit("Publish edits to the Google listing for USD 2500", approval)).toEqual({
      kind: "price",
      stated: { currency: "USD", amount: 2500 },
    });
  });
});
