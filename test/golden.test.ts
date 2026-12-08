// Golden tests against the committed store: the three demo verdicts, and
// what each decisive link does to ALL three lines when it is removed.
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyStoreToTemp, openStore, type Store } from "../src/graph/db.ts";
import { checkQuote, whatIfCheck } from "../src/engine/check.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RECORDED_SHA = readFileSync(join(ROOT, "data", "STORE_SHA"), "utf8").trim();

let ro: Store;
let rw: Store;

beforeAll(() => {
  ro = openStore(COMMITTED_STORE, { readOnly: true });
  rw = openStore(copyStoreToTemp(COMMITTED_STORE, "golden"));
});

const recs = (s: Store, link?: string) =>
  (link ? whatIfCheck(s, "Q-DEMO", link).without : checkQuote(s, "Q-DEMO")).verdicts.map((v) => v.recommendation);

describe("Q-DEMO on the committed store", () => {
  it("matches the recorded store hash", () => {
    expect(checkQuote(ro, "Q-DEMO").storeSha).toBe(RECORDED_SHA);
  });

  it("line 1's promise holds only once the dashboard is live, and the 5 Aug launch message meets that", () => {
    const [v] = checkQuote(ro, "Q-DEMO", { line: 1 }).verdicts;
    expect(v!.committed.supporting[0]!.conditions).toEqual([
      expect.objectContaining({ id: "COND-LIVE", label: "the agency launched the dashboard", state: "satisfied" }),
    ]);
  });

  it("line 1: NO CHARGE, from the 12 Jul sent promise; the internal 'quote it' note is outranked", () => {
    const [v] = checkQuote(ro, "Q-DEMO", { line: 1 }).verdicts;
    expect(v!.recommendation).toBe("NO_CHARGE");
    expect(v!.resolution).toMatchObject({ kind: "one", deliverableId: "D-DASH" });
    expect(v!.committed.supporting.map((e) => [e.source.messageId, e.quote])).toEqual([
      ["M-0712", "Once it's live, tweaks to the final design are on us"],
    ]);
    expect(v!.committed.overridden.map((e) => e.source.messageId)).toEqual(["M-0922"]);
  });

  it("line 2: CHARGE, new work beyond the accepted clause, price approved; the unsent draft is outranked", () => {
    const [v] = checkQuote(ro, "Q-DEMO", { line: 2 }).verdicts;
    expect(v!.recommendation).toBe("CHARGE");
    expect(v!.committed.verdict).toBe("NEW_WORK_AFFIRMED");
    expect(v!.committed.supporting.map((e) => [e.source.messageId, e.authority])).toEqual([["SA-1-4", "CLIENT_ACCEPTED"]]);
    expect(v!.committed.overridden.map((e) => [e.source.messageId, e.authority])).toEqual([["M-0929", "AGENCY_DRAFT"]]);
    expect(v!.authorised).toMatchObject({ kind: "PRICE_APPROVED", approval: { messageId: "M-1002", amount: 250 } });
  });

  it("line 3: ASK whether the client approved Q-3", () => {
    const [v] = checkQuote(ro, "Q-DEMO", { line: 3 }).verdicts;
    expect(v!.recommendation).toBe("ASK");
    expect(v!.committed.verdict).toBe("CONDITIONAL");
    expect(v!.question).toBe("Has the client approved the SMS quote (Q-3)?");
  });

  it("every line lists the links its answer depends on", () => {
    const links = checkQuote(ro, "Q-DEMO").verdicts.map((v) => v.decisiveLinks.map((l) => l.id));
    expect(links[0]).toEqual([
      "NAMES-new-dashboard",
      "ABOUT-C-DASH-FREE",
      "REQUIRES-C-DASH-FREE-COND-LIVE",
      "SATISFIED_BY-COND-LIVE",
    ]);
    expect(links[1]).toEqual(["NAMES-google-listing", "ABOUT-C-LIST-EXCL", "ACCEPTED-SA-1", "FOR-PA-LIST"]);
    expect(links[2]).toEqual([
      "NAMES-whatsapp-reminder-template",
      "NAMES-whatsapp-template",
      "ABOUT-C-WA-FREE",
      "REQUIRES-C-WA-FREE-COND-Q3",
    ]);
  });
});

describe("what-if: remove one link, all three lines re-checked, then rolled back", () => {
  const CASES: [string, string[]][] = [
    ["NAMES-new-dashboard", ["ASK", "CHARGE", "ASK"]],
    ["ABOUT-C-DASH-FREE", ["ASK", "CHARGE", "ASK"]],
    ["NAMES-google-listing", ["NO_CHARGE", "ASK", "ASK"]],
    ["ACCEPTED-SA-1", ["NO_CHARGE", "ASK", "ASK"]],
    ["FOR-PA-LIST", ["NO_CHARGE", "ASK", "ASK"]],
    ["REQUIRES-C-WA-FREE-COND-Q3", ["NO_CHARGE", "CHARGE", "ASK"]],
    ["NAMES-whatsapp-reminder-template", ["NO_CHARGE", "CHARGE", "ASK"]],
  ];
  for (const [link, expected] of CASES) {
    it(`without ${link}: ${expected.join(", ")}`, () => {
      expect(recs(rw, link)).toEqual(expected);
      expect(recs(rw)).toEqual(["NO_CHARGE", "CHARGE", "ASK"]);
    });
  }

  it("the explanation for line 1 names the lost promise and the question", () => {
    const w = whatIfCheck(rw, "Q-DEMO", "NAMES-new-dashboard", { line: 1 });
    expect(w.explanations[0]).toBe(
      'NO CHARGE becomes ASK. Without this link, "new dashboard" no longer leads to Clinic dashboard, ' +
        `so the 2026-07-12 message "Once it's live, tweaks to the final design are on us" no longer applies to this line. ` +
        "Missing evidence is never a reason to charge. " +
        'The checker now asks: Is "new dashboard" the same item as Clinic dashboard?',
    );
  });

  it("removing the acceptance explains that an unaccepted limit cannot make paid new work", () => {
    const w = whatIfCheck(rw, "Q-DEMO", "ACCEPTED-SA-1", { line: 2 });
    expect(w.explanations[0]).toContain("the client never accepted the agreement");
    expect(w.without.verdicts[0]!.question).toContain("never accepted");
  });

  it("removing line 1's condition link keeps the stated condition: never 'unconditional' next to ASK", () => {
    const w = whatIfCheck(rw, "Q-DEMO", "REQUIRES-C-DASH-FREE-COND-LIVE", { line: 1 });
    expect(w.without.verdicts[0]!.recommendation).toBe("ASK");
    expect(w.explanations[0]).not.toContain("unconditional promise");
    expect(w.explanations[0]).toContain(`The 2026-07-12 message still says "Once it's live"`);
  });

  it("removing who wrote the launch message explains why the condition is no longer met", () => {
    const w = whatIfCheck(rw, "Q-DEMO", "BY-M-0805", { line: 1 });
    expect(w.without.verdicts[0]!.recommendation).toBe("ASK");
    expect(w.explanations[0]).toContain("nothing shows who wrote M-0805, so it no longer shows that the agency launched the dashboard");
    expect(w.explanations[0]).not.toContain("Rules before");
  });

  it("the store is identical after every what-if", () => {
    expect(checkQuote(rw, "Q-DEMO").storeSha).toBe(RECORDED_SHA);
  });
});

describe("seeding is reproducible", () => {
  it("seeding the story into a fresh folder gives the recorded store hash", () => {
    const out = join(mkdtempSync(join(tmpdir(), "bs-reseed-")), "store");
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/seed.ts", "--source", "data/story", "--out", out], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(r.stderr).toBe("");
    expect(r.stdout).toContain(`STORE_SHA ${RECORDED_SHA}`);
  });
});
