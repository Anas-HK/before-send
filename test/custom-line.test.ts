// "Check a line of your own": any line text, checked against the same graph
// as if it were added to the quote, through the same resolver and rules.
import { describe, it, expect, beforeAll } from "vitest";
import { openStore, type Store } from "../src/graph/db.ts";
import { checkCustomLine, checkLines } from "../src/engine/check.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

let store: Store;
beforeAll(() => {
  store = openStore(COMMITTED_STORE, { readOnly: true });
});

const check = (text: string, changeKind: string, touches: string[] = []) =>
  checkCustomLine(store, "Q-DEMO", { text, changeKind, touches });

describe("a line of your own", () => {
  it("another name for the dashboard reaches the July promise: NO CHARGE", () => {
    const v = check("Spacing fixes on the Design v4 screens", "design_tweak");
    expect(v.recommendation).toBe("NO_CHARGE");
    expect(v.resolution).toMatchObject({ kind: "one", deliverableName: "Clinic dashboard" });
    expect(v.committed.supporting[0]!.quote).toBe("Once it's live, tweaks to the final design are on us");
  });

  it("more listing editing on the same quote cannot reuse the USD 250 approval line 2 already uses: ASK", () => {
    const v = check("Let staff edit the Google listing hours", "new_feature", ["write_external"]);
    expect(v.recommendation).toBe("ASK");
    expect(v.authorised.misfit).toMatchObject({ kind: "used", usedBy: 2 });
    expect(v.question).toBe(
      `The client's USD 250 approval for "listing editing" (M-1002) already covers line 2 of this quote. Is this more work the client must approve?`,
    );
  });

  it("deleting the listing is not the editing the client approved: ASK, showing the approval", () => {
    const v = check("Permanently delete the Google listing", "new_feature", ["write_external"]);
    expect(v.recommendation).toBe("ASK");
    expect(v.authorised.kind).toBe("APPROVAL_MISMATCH");
    expect(v.authorised.misfit?.approval.quote).toBe("Approved, go ahead with the listing editing for USD 250.");
    expect(v.question).toBe(
      'The client approved USD 250 for "listing editing" (M-1002). Does that cover "Permanently delete the Google listing"? If not, quote it first.',
    );
  });

  it("the approved work at another price: ASK which price stands", () => {
    const v = check("Publish edits to the Google listing for USD 2500", "new_feature", ["write_external"]);
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toBe(
      'The client approved USD 250 for "listing editing" (M-1002), but this line says USD 2500. Which price stands?',
    );
  });

  it("the approved work at the approved price, but already billed on line 2: ASK", () => {
    const v = check("Publish edits to the Google listing for USD 250", "new_feature", ["write_external"]);
    expect(v.recommendation).toBe("ASK");
    expect(v.authorised.misfit?.kind).toBe("used");
  });

  it("the WhatsApp template under its short name is still conditional on Q-3: ASK", () => {
    const v = check("WhatsApp template wording", "design_tweak");
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toBe("Has the client approved the SMS quote (Q-3)?");
  });

  it("a new dashboard feature only an internal note mentions: ASK, never CHARGE", () => {
    const v = check("Clinic dashboard export to Excel", "new_feature");
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toContain("Only an internal note");
  });

  it("a long line still finds a name near its end", () => {
    const v = check(
      "Small careful polish passes across colours fonts buttons headers footers margins for the new dashboard",
      "design_tweak",
    );
    expect(v.resolution).toMatchObject({ kind: "one", deliverableName: "Clinic dashboard" });
  });

  it("a signed limit the line does not cross is not 'outranked', and the question names it", () => {
    const v = check("Let staff publish edits to the Google listing", "design_tweak");
    expect(v.recommendation).toBe("ASK");
    expect(v.committed.overridden.map((e) => e.commitmentId)).not.toContain("C-LIST-EXCL");
    expect(v.committed.outOfScope.map((e) => e.commitmentId)).toContain("C-LIST-EXCL");
    expect(v.question).toBe(
      'Clause 4 of "Service agreement, phase one" says "Editing the listing is not included." Does this line do what that excludes (write to an outside system)? If so, it is new work the client must approve first.',
    );
  });

  it("the signed clause comes before an unsent draft in the question", () => {
    const v = check("Let staff publish edits to the Google listing", "new_feature");
    expect(v.question).toContain('Clause 4 of "Service agreement, phase one" says "Editing the listing is not included."');
  });

  it("something no name in the history matches: ASK which item it is", () => {
    const v = check("Online booking page", "new_feature");
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toContain("Nothing in the project history names it");
  });

  it("before the launch on 5 Aug, the July promise ('Once it's live') does not yet cover tweaks", () => {
    const before = checkCustomLine(
      store,
      "Q-DEMO",
      { text: "Spacing fixes on the Design v4 screens", changeKind: "design_tweak" },
      "2026-08-04T23:59:59Z",
    );
    expect(before.recommendation).toBe("ASK");
    expect(before.question).toBe("Has the agency launched the dashboard?");
    const after = checkCustomLine(
      store,
      "Q-DEMO",
      { text: "Spacing fixes on the Design v4 screens", changeKind: "design_tweak" },
      "2026-08-05T09:00:00Z",
    );
    expect(after.recommendation).toBe("NO_CHARGE");
  });

  it("is checked as of the quote's date unless another moment is given", () => {
    expect(check("Spacing fixes on the Design v4 screens", "design_tweak").recommendation).toBe("NO_CHARGE");
    const early = checkCustomLine(
      store,
      "Q-DEMO",
      { text: "Spacing fixes on the Design v4 screens", changeKind: "design_tweak" },
      "2026-07-11T00:00:00Z",
    );
    expect(early.recommendation).toBe("ASK");
  });

  it("refuses input it cannot check, with a plain message", () => {
    expect(() => check("", "design_tweak")).toThrow("Write the line's text");
    expect(() => check("x".repeat(201), "design_tweak")).toThrow("200 characters");
    expect(() => check("Fix it", "magic")).toThrow('Change kind must be one of: design_tweak, new_feature, backend, revision');
    expect(() => check("Fix it", "design_tweak", ["delete_everything"])).toThrow("write_external");
  });
});

describe("audit of 8 Dec: no confident answer for more than the evidence covers", () => {
  // With the USD 250 approval still available (the line is first on its quote).
  const first = (text: string) =>
    checkLines(store, [{ id: "X1", n: 1, text, changeKind: "new_feature", hours: 1, touches: ["write_external"] }], "2026-10-05T09:00:00Z")[0]!;

  it("the plain listing line, first on a quote, is still CHARGE", () => {
    expect(first("Publish edits to the Google listing").recommendation).toBe("CHARGE");
  });

  for (const tail of [" for CAD 2500", " for USD 250 per month", " for USD 250 plus USD 2000", " and build a booking system"]) {
    it(`"Publish edits to the Google listing${tail}" is ASK, never CHARGE, with the approval available`, () => {
      expect(first(`Publish edits to the Google listing${tail}`).recommendation).toBe("ASK");
    });
  }

  it("a line that bundles new work with promised work is ASK, asking to split it", () => {
    const v = check("Adjust Design v4 spacing and build a new booking system", "design_tweak");
    expect(v.recommendation).toBe("ASK");
    expect(v.resolution.kind).toBe("several");
    expect(v.question).toBe(
      'This line holds more than one piece of work: "Adjust Design v4 spacing" (Clinic dashboard) and "build a new booking system" (no item in the project history). Split it into separate lines, so each is checked on its own?',
    );
  });

  it("two tasks on the same item are ASK too: a confident answer is for one piece of work", () => {
    const v = check("Adjust Design v4 spacing and rebuild the Design v4 backend", "design_tweak");
    expect(v.resolution.kind).toBe("several");
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toContain('"rebuild the Design v4 backend" (Clinic dashboard)');
  });
});

describe("second audit of 8 Dec", () => {
  const first = (text: string) =>
    checkLines(store, [{ id: "X1", n: 1, text, changeKind: "new_feature", hours: 1, touches: ["write_external"] }], "2026-10-05T09:00:00Z")[0]!;
  for (const text of [
    "Publish edits to the Google listing for 2500 USD",
    "Publish edits to the Google listing for 2500 CAD",
    "Publish edits to the Google listing for USD 250 per visit",
    "Publish edits to the Google listing and delete the Google listing",
  ]) {
    it(`"${text}" is ASK with the approval available`, () => {
      expect(first(text).recommendation).toBe("ASK");
    });
  }
  it("'including a new booking system' is not covered by the July design promise: ASK", () => {
    const v = check("Adjust Design v4 spacing including a new booking system", "design_tweak");
    expect(v.recommendation).toBe("ASK");
    expect(v.resolution.kind).toBe("several");
  });
});

describe("third audit of 8 Dec", () => {
  const first = (text: string) =>
    checkLines(store, [{ id: "X1", n: 1, text, changeKind: "new_feature", hours: 1, touches: ["write_external"] }], "2026-10-05T09:00:00Z")[0]!;
  for (const tail of [" for CAD$250", " for $250 CAD", " for two thousand dollars", " for USD 250 a visit", " for USD 250 +VAT", " and permanently delete the Google listing"]) {
    it(`"Publish edits to the Google listing${tail}" is ASK with the approval available`, () => {
      expect(first(`Publish edits to the Google listing${tail}`).recommendation).toBe("ASK");
    });
  }
});

describe("fourth audit of 8 Dec: both directions, with the USD 250 approval still available", () => {
  const first = (text: string) =>
    checkLines(store, [{ id: "X1", n: 1, text, changeKind: "new_feature", hours: 1, touches: ["write_external"] }], "2026-10-05T09:00:00Z")[0]!
      .recommendation;
  const L = "Publish edits to the Google listing";
  for (const text of [
    "Disable editing of the Google listing",
    "Turn off editing of the Google listing",
    "Stop staff editing the Google listing",
    "Revoke staff edits to the Google listing",
    "Lock the Google listing against edits",
    "Undo the edits to the Google listing",
    `${L} for $250 thousand`,
    `${L} for 250 grand`,
    `${L} for $250 Canadian dollars`,
    `${L} for USD 250 plus commission`,
    `${L} for USD 250 plus 10%`,
    `${L}. Delete the old photos.`,
    `${L}. Build a booking page.`,
    `${L} from USD 250`,
  ]) {
    it(`ASK: "${text}"`, () => expect(first(text)).toBe("ASK"));
  }
  for (const text of [
    L,
    "Enable editing of the Google listing",
    "Let staff publish edits to the Google listing",
    `${L} from the admin panel for USD 250`,
    `${L} for USD 250.00`,
    `${L} for USD 250.`,
    `${L}.`,
    `${L} about the opening hours`,
    `${L} for up to 3 locations`,
    `${L} banner`,
    `${L} notes`,
    `${L} for $250`,
    `${L} for 250 USD`,
  ]) {
    it(`CHARGE: "${text}"`, () => expect(first(text)).toBe("CHARGE"));
  }
  it("a full stop between two tasks splits the line; a trailing full stop does not", () => {
    expect(check("Adjust Design v4 spacing. Build a booking system.", "design_tweak").recommendation).toBe("ASK");
    expect(check("Spacing fixes on the Design v4 screens.", "design_tweak").recommendation).toBe("NO_CHARGE");
    expect(check("Adjust spacing and alignment on Design v4", "design_tweak").recommendation).toBe("NO_CHARGE");
  });
});
