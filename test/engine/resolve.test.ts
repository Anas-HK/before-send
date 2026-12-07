import { describe, it, expect } from "vitest";
import { chooseResolution, type AliasHit } from "../../src/engine/resolve.ts";
import { aliasCovers, buildFtQuery, sameWord, significantWords } from "../../src/engine/text.ts";

const LINE = "Apply the new dashboard design";

function linked(aliasText: string, linkId: string, score = 1): AliasHit {
  return { aliasId: `A-${linkId}`, aliasText, score, linkId, deliverableId: "D-DASH", deliverableName: "Clinic dashboard" };
}

describe("buildFtQuery", () => {
  it("emits only lowercase letter/digit terms, fuzzy on 5+ letters", () => {
    expect(buildFtQuery(LINE)).toBe("apply~1 OR new OR dashboard~1 OR design~1");
  });
  it("keeps short words that hold a digit", () => {
    expect(buildFtQuery("Proposal 19, v4")).toBe("proposal~1 OR 19 OR v4");
  });
  it("neutralises operators, quotes and parentheses from pasted text", () => {
    expect(buildFtQuery('"new dashboard" AND (NOT listing) +edit')).toBe(
      "new OR dashboard~1 OR listing~1 OR edit",
    );
  });
  it("returns null when nothing meaningful is left", () => {
    expect(buildFtQuery("to the, of a")).toBeNull();
  });
});

describe("coverage rule", () => {
  it("every significant alias word must appear in the line", () => {
    expect(aliasCovers("new dashboard", LINE)).toBe(true);
    expect(aliasCovers("Clinic dashboard", LINE)).toBe(false);
    expect(aliasCovers("Design v4", LINE)).toBe(false);
    expect(aliasCovers("Proposal 19", LINE)).toBe(false);
  });
  it("forgives one typo only in words of five or more letters", () => {
    expect(sameWord("dashbord", "dashboard")).toBe(true);
    expect(sameWord("nwe", "new")).toBe(false);
    expect(significantWords("the new UI")).toEqual(["new"]);
  });
});

describe("chooseResolution (anti-bypass)", () => {
  it("resolves through the covering alias", () => {
    const r = chooseResolution(LINE, [
      linked("Clinic dashboard", "NAMES-clinic-dashboard", 2),
      linked("new dashboard", "NAMES-new-dashboard", 1),
    ]);
    expect(r.kind).toBe("one");
    if (r.kind === "one") expect(r.via.map((v) => v.linkId)).toEqual(["NAMES-new-dashboard"]);
  });

  it("given only Clinic dashboard, Design v4 and Proposal 19, the line is never resolved", () => {
    const r = chooseResolution(LINE, [
      linked("Clinic dashboard", "NAMES-clinic-dashboard", 3),
      linked("Design v4", "NAMES-design-v4", 2),
      linked("Proposal 19", "NAMES-proposal-19", 1),
    ]);
    expect(r.kind).toBe("none");
    expect(r.kind === "none" && r.candidates[0]?.deliverableName).toBe("Clinic dashboard");
  });

  it("a covering alias whose link is missing gives 'unlinked' with the alias text as the phrase", () => {
    const r = chooseResolution(LINE, [
      linked("Clinic dashboard", "NAMES-clinic-dashboard"),
      { aliasId: "A-DASH-NEW", aliasText: "new dashboard", score: 5, linkId: null, deliverableId: null, deliverableName: null },
    ]);
    expect(r).toMatchObject({ kind: "unlinked", phrase: "new dashboard" });
  });

  it("two deliverables both covered gives 'ambiguous'", () => {
    const r = chooseResolution("Change the booking colours", [
      { aliasId: "A1", aliasText: "booking", score: 1, linkId: "N1", deliverableId: "D-W", deliverableName: "Booking widget" },
      { aliasId: "A2", aliasText: "booking", score: 1, linkId: "N2", deliverableId: "D-E", deliverableName: "Booking confirmation emails" },
    ]);
    expect(r.kind).toBe("ambiguous");
  });
});
