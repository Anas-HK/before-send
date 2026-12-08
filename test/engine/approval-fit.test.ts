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

describe("second audit of 8 Dec: any amount or term the checker cannot pin to the approved price is a question", () => {
  const approval = { work: "listing editing", amount: 250, currency: "USD" };
  const base = "Publish edits to the Google listing";
  for (const tail of [
    " for 2500 USD",
    " for 2500 CAD",
    " for 2500",
    " for 250",
    " for 2500 dollars",
    " for 250 Canadian dollars",
    " for $250k",
    " for USD 250-500",
    " for USD 250 to 500",
    " for USD 250 per visit",
    " for USD 250 twice",
    " for USD 250 x2",
    " for USD 250 (plus tax)",
    " and delete the Google listing",
  ]) {
    it(`"${base}${tail}" does not fit the USD 250 approval`, () => {
      expect(approvalMisfit(base + tail, approval)).not.toBeNull();
    });
  }
  it("numbers that count something else, and the approved price written plainly, still fit", () => {
    for (const tail of ["", " for USD 250", " for $250", " for 250 USD", " for 250 dollars", ", 6 hours", " on 3 listings", " v2 for USD 250", " by 12 Oct"]) {
      expect(approvalMisfit(base + tail, approval)).toBeNull();
    }
  });
  it("a currency written after the amount is read, even after a lowercase word", () => {
    expect(statedPrices("for 2500 USD")).toEqual([{ currency: "USD", amount: 2500 }]);
    expect(statedPrices("for 2500 CAD")).toEqual([{ currency: "CAD", amount: 2500 }]);
  });
  it("'including' adds a piece of work, whatever follows it", () => {
    expect(splitTasks("Adjust Design v4 spacing including a new booking system")).toEqual([
      "Adjust Design v4 spacing",
      "a new booking system",
    ]);
    expect(splitTasks("Adjust Design v4 spacing, including a new booking system")).toHaveLength(2);
  });
});

describe("third audit of 8 Dec: explicit currency, terms, unpinned money and adverbs", () => {
  const approval = { work: "listing editing", amount: 250, currency: "USD" };
  const B = "Publish edits to the Google listing";
  const asks = (s: string) => approvalMisfit(B + s, approval) !== null || splitTasks(B + s).length > 1;
  for (const s of [
    " for CAD$250", " for $250 CAD", " for C$250", " for A$250", " for 250 AUD", " for USD 250 CAD", " for US$2,500",
    " for two thousand dollars", " for a few hundred dollars", " for two hundred and fifty dollars",
    " for USD 250 a visit", " for USD 250 a pop", " for USD 250 each", " for USD 250 apiece", " for 250 USD/month",
    " for USD 250 +VAT", " for USD 250 + tax", " for USD 250 incl. VAT", " for USD 250 ex VAT", " for USD 250 and USD 50 shipping",
    " for USD 250, rush fee extra", " for USD 250 retainer", " for USD 250 subscription", " for USD 250 double",
    " from USD 250", " for at least USD 250", " for up to USD 250", " for about USD 250", " for ~USD 250", " for USD 250+",
    " for USD 250 or more", " for USD 250 (estimated)", " and permanently delete the Google listing", ", then permanently delete it",
  ]) {
    it(`"${B}${s}" never fits the USD 250 approval`, () => expect(asks(s)).toBe(true));
  }
  it("the approved price written plainly, and numbers that count something else, still fit", () => {
    for (const s of ["", " for USD 250", " for $250", " for US$250", " for 250 USD", " for USD 250.00", " for USD250", ", 6 hours", " on 3 listings", " by 12 Oct", " in 2026", " (v2)", " for 250 dollars"]) {
      expect(asks(s)).toBe(false);
    }
  });
  it("an adverb before a verb still starts a new task, and 'apply' is not an adverb", () => {
    expect(splitTasks("Publish edits and permanently delete the listing")).toHaveLength(2);
    expect(splitTasks("Adjust spacing and apply the new colours")).toHaveLength(2);
  });
});
