// A price approval authorizes only the work the client named, and only the
// price the client approved. Anything else is a question, never a charge.
import { describe, it, expect } from "vitest";
import { approvalMisfit, coversWork, splitTasks, statedPrice, statedPrices } from "../../src/engine/text.ts";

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

describe("terms the client never approved (audit of 8 Dec)", () => {
  const approval = { work: "listing editing", amount: 250, currency: "USD" };
  it("another currency is another price, even one the checker has no symbol for", () => {
    expect(approvalMisfit("Publish edits to the Google listing for CAD 2500", approval)).toEqual({
      kind: "price",
      stated: { currency: "CAD", amount: 2500 },
    });
    expect(approvalMisfit("Publish edits to the Google listing for CAD 250", approval)?.kind).toBe("price");
  });
  it("more than one price is a question, even when one of them is the approved price", () => {
    expect(approvalMisfit("Publish edits to the Google listing for USD 250 plus USD 2000", approval)).toEqual({
      kind: "prices",
      prices: [
        { currency: "USD", amount: 250 },
        { currency: "USD", amount: 2000 },
      ],
    });
  });
  it("a recurring price is not the one-off amount the client approved", () => {
    for (const terms of ["for USD 250 per month", "for USD 250 monthly", "at $250/mo", "for USD 250 a year"]) {
      expect(approvalMisfit(`Publish edits to the Google listing ${terms}`, approval)?.kind).toBe("recurring");
    }
  });
  it("lowercase words before a number are not a currency, and hours are not a price", () => {
    expect(statedPrices("Listing edits for 250 hours, 6 hours")).toEqual([]);
    expect(statedPrices("Listing edits, USD 2,500.00 and £40")).toEqual([
      { currency: "USD", amount: 2500 },
      { currency: "GBP", amount: 40 },
    ]);
  });
});

describe("pieces of work in one line", () => {
  it("a second verb after 'and' starts a second task", () => {
    expect(splitTasks("Adjust Design v4 spacing and build a new booking system")).toEqual([
      "Adjust Design v4 spacing",
      "build a new booking system",
    ]);
    expect(splitTasks("Publish edits to the Google listing; create a booking page")).toHaveLength(2);
  });
  it("words that are not a new task stay with the task before them", () => {
    expect(splitTasks("Adjust spacing and alignment on Design v4")).toEqual(["Adjust spacing and alignment on Design v4"]);
    expect(splitTasks("Publish edits to the Google listing for USD 250 plus USD 2000")).toEqual([
      "Publish edits to the Google listing for USD 250 plus USD 2000",
    ]);
    expect(splitTasks("Design v4 tweaks, 6 hours")).toEqual(["Design v4 tweaks, 6 hours"]);
    expect(splitTasks("Logo and design tweaks")).toEqual(["Logo and design tweaks"]);
    expect(splitTasks("Spacing and Design v4 fixes")).toEqual(["Spacing and Design v4 fixes"]);
  });
  it("a word that is often a noun starts a task only when an object follows it", () => {
    expect(splitTasks("Adjust Design v4 spacing and fix the booking flow")).toEqual([
      "Adjust Design v4 spacing",
      "fix the booking flow",
    ]);
  });
  it("the demo quote's lines are one task each", () => {
    for (const l of ["Apply the new dashboard design", "Let staff publish edits to the Google listing", "WhatsApp reminder template tweak"]) {
      expect(splitTasks(l)).toEqual([l]);
    }
  });
});
