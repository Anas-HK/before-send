// "Check a line of your own": any line text, checked against the same graph
// as if it were added to the quote, through the same resolver and rules.
import { describe, it, expect, beforeAll } from "vitest";
import { openStore, type Store } from "../src/graph/db.ts";
import { checkCustomLine } from "../src/engine/check.ts";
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
    expect(v.committed.supporting[0]!.quote).toBe("tweaks to the final design are on us");
  });

  it("editing the Google listing, which the client approved at USD 250: CHARGE", () => {
    const v = check("Let staff edit the Google listing hours", "new_feature", ["write_external"]);
    expect(v.recommendation).toBe("CHARGE");
    expect(v.authorised.approval?.quote).toBe("Approved, go ahead with the listing editing for USD 250.");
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

  it("the approved work at the approved price: CHARGE", () => {
    expect(check("Publish edits to the Google listing for USD 250", "new_feature", ["write_external"]).recommendation).toBe("CHARGE");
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

  it("something no name in the history matches: ASK which item it is", () => {
    const v = check("Online booking page", "new_feature");
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toContain("Nothing in the project history names it");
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
