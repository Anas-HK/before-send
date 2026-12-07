// The quote's history: how each line's answer formed as the project went on.
// Every step is the real checker run "as of" the moment a fact took effect.
import { describe, it, expect, beforeAll } from "vitest";
import { openStore, type Store } from "../src/graph/db.ts";
import { checkQuote } from "../src/engine/check.ts";
import { quoteTimeline, type Timeline } from "../src/engine/timeline.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

let store: Store;
let t: Timeline;

beforeAll(() => {
  store = openStore(COMMITTED_STORE, { readOnly: true });
  t = quoteTimeline(store, "Q-DEMO");
});

const recs = (s: { verdicts: { recommendation: string }[] }) => s.verdicts.map((v) => v.recommendation);

describe("quote timeline", () => {
  it("starts before any fact, with every line at ASK, and ends at the quote's own answers", () => {
    expect(recs(t.start)).toEqual(["ASK", "ASK", "ASK"]);
    expect(t.events.length).toBeGreaterThan(0);
    expect(recs(t.events.at(-1)!)).toEqual(["NO_CHARGE", "CHARGE", "ASK"]);
    expect(t.quoteAt).toBe("2026-10-05T10:00:00Z");
    expect(t.start.asOf < t.events[0]!.at).toBe(true);
  });

  it("lists the facts in time order and nothing after the quote date", () => {
    const ats = t.events.map((e) => e.at);
    expect([...ats].sort()).toEqual(ats);
    expect(new Set(ats).size).toBe(ats.length);
    expect(ats.every((a) => a <= t.quoteAt)).toBe(true);
  });

  it("records exactly two changes of answer: line 1 on 20 Sep and line 2 on 2 Oct", () => {
    const changed = t.events.flatMap((e) =>
      e.changes.filter((c) => c.from !== c.to).map((c) => ({ day: e.at.slice(0, 10), n: c.n, from: c.from, to: c.to })),
    );
    expect(changed).toEqual([
      { day: "2026-09-20", n: 1, from: "ASK", to: "NO_CHARGE" },
      { day: "2026-10-02", n: 2, from: "ASK", to: "CHARGE" },
    ]);
  });

  it("says in plain words which fact took effect, with its source", () => {
    const day = (d: string) => t.events.find((e) => e.at.startsWith(d))!;
    expect(day("2026-09-20").facts).toContainEqual(
      expect.objectContaining({ kind: "name", source: "M-0920", label: '"new dashboard" becomes a name for Clinic dashboard' }),
    );
    expect(day("2026-10-02").facts).toContainEqual(
      expect.objectContaining({
        kind: "approval",
        source: "M-1002",
        label: 'Mara Quinn (client) approves USD 250 for Listing panel: "Approved, go ahead with the listing editing for USD 250."',
      }),
    );
    expect(day("2026-07-12").facts).toContainEqual(
      expect.objectContaining({
        kind: "commitment",
        source: "M-0712",
        label: `Sam Ortiz tells the client: "Once it's live, tweaks to the final design are on us"`,
      }),
    );
    expect(day("2026-06-10").facts).toContainEqual(
      expect.objectContaining({ kind: "accepted", source: "M-0610", label: 'Mara Quinn (client) accepts "Service agreement, phase one"' }),
    );
  });

  it("keeps a fact that changes a line's evidence without changing its answer (the internal note)", () => {
    const note = t.events.find((e) => e.at.startsWith("2026-09-22"))!;
    expect(note.facts.map((f) => f.label)).toContain('Internal note by Sam Ortiz: "quote the new dashboard changes"');
    expect(note.changes).toEqual([expect.objectContaining({ n: 1, from: "NO_CHARGE", to: "NO_CHARGE" })]);
  });

  it("keeps a fact that changes only the question (the conditional WhatsApp promise)", () => {
    const promise = t.events.find((e) => e.at.startsWith("2026-08-14"))!;
    const c = promise.changes.find((x) => x.n === 3)!;
    expect(c).toMatchObject({ from: "ASK", to: "ASK" });
    expect(promise.verdicts[2]!.question).toBe("Has the client approved the SMS quote (Q-3)?");
  });

  it("before a name was ever used, the checker does not know it: on 14 Aug 'new dashboard' is no name yet", () => {
    const aug = t.events.find((e) => e.at.startsWith("2026-08-14"))!;
    expect(aug.verdicts[0]!.question).toBe(
      'Which deliverable does "Apply the new dashboard design" refer to? Closest: Clinic dashboard.',
    );
  });

  it("drops facts that touch no line of this quote (the SMS reminders name)", () => {
    const facts = t.events.flatMap((e) => e.facts.map((f) => f.label));
    expect(facts.some((l) => l.includes("SMS reminders"))).toBe(false);
  });

  it("every step equals a fresh check of the quote as of that moment", () => {
    for (const step of [t.start, ...t.events.map((e) => ({ asOf: e.at, verdicts: e.verdicts }))]) {
      const fresh = checkQuote(store, "Q-DEMO", { asOf: step.asOf }).verdicts;
      expect(step.verdicts.map((v) => [v.n, v.recommendation, v.question ?? null])).toEqual(
        fresh.map((v) => [v.n, v.recommendation, v.question ?? null]),
      );
    }
  });
});
