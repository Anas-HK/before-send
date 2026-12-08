// One test per decision-table row and pipeline rule, plus a property test:
// CHARGE only ever appears with PRICED or NEW_WORK_AFFIRMED, an approved
// price, and status FOUND.
import { describe, it, expect } from "vitest";
import { decide } from "../../src/engine/decide.ts";
import type {
  ApprovalIn,
  Authority,
  Effect,
  Ev,
  EvidenceBundle,
  PolicyIn,
  QuoteLineIn,
  Resolution,
} from "../../src/engine/types.ts";

const ONE: Resolution = {
  kind: "one",
  deliverableId: "D",
  deliverableName: "Item",
  via: [{ aliasId: "A", aliasText: "item", linkId: "NAMES-item" }],
};

let seq = 0;
function ev(p: Partial<Ev> & { effect: Effect; authority: Authority }): Ev {
  seq += 1;
  const at = p.at ?? "2026-07-01T10:00:00Z";
  return {
    commitmentId: p.commitmentId ?? `C${seq}`,
    covers: ["design_tweak", "new_feature", "backend"],
    quote: `quote ${seq}`,
    conditions: [],
    links: { about: `ABOUT-C${seq}`, from: `FROM-C${seq}` },
    source: {
      messageId: `M${seq}`,
      at,
      channel: "email",
      status: p.authority === "INTERNAL" ? "INTERNAL" : p.authority === "AGENCY_DRAFT" ? "DRAFT" : "SENT",
      speaker: "Someone",
      side: p.authority === "CLIENT_REQUEST" || p.authority === "CLIENT_ACCEPTED" ? "client" : "agency",
      text: `quote ${seq}`,
      quoteStart: 0,
      quoteEnd: 7,
    },
    ...p,
    at,
  };
}

function line(p: Partial<QuoteLineIn> = {}): QuoteLineIn {
  return { id: "L1", n: 1, text: "Do the thing", changeKind: "design_tweak", hours: 3, touches: [], ...p };
}

function bundle(p: Partial<EvidenceBundle> = {}): EvidenceBundle {
  return {
    line: line(),
    asOf: "2026-10-05T10:00:00Z",
    resolution: ONE,
    evidence: [],
    policies: [],
    approvals: [],
    ...p,
  };
}

// The test line is "Do the thing": this approval names that work.
const approved: ApprovalIn = { id: "PA-1", state: "approved", work: "thing", amount: 250, currency: "USD", at: "2026-10-02T10:00:00Z", linkId: "FOR-PA-1", messageId: "M-PA" };
const approvedOtherWork: ApprovalIn = { ...approved, id: "PA-3", work: "listing editing", linkId: "FOR-PA-3" };
const pending: ApprovalIn = { ...approved, id: "PA-2", state: "pending", linkId: "FOR-PA-2" };
const smallTweaks: PolicyIn = { id: "POL-1", text: "small tweaks free", maxHours: 2, kinds: ["design_tweak"], linkId: "GOVERNS-POL-1" };

describe("decision table", () => {
  it("T1 an accepted priced change order with an approval that fits -> PRICED, CHARGE", () => {
    const v = decide(bundle({ evidence: [ev({ effect: "PRICED", authority: "CLIENT_ACCEPTED" })], approvals: [approved] }));
    expect(v).toMatchObject({ recommendation: "CHARGE", status: "FOUND", committed: { verdict: "PRICED" } });
    expect(v.authorised.approval?.id).toBe("PA-1");
  });

  it("T1 a priced change order alone authorises nothing: no fitting approval -> ASK", () => {
    const priced = ev({ effect: "PRICED", authority: "CLIENT_ACCEPTED" });
    const none = decide(bundle({ evidence: [priced] }));
    expect(none.recommendation).toBe("ASK");
    expect(none.question).toBe(`The client accepted "${priced.quote}", but no approved price fits "Do the thing". Has the client approved its price?`);
    const other = decide(bundle({ evidence: [priced], approvals: [approvedOtherWork] }));
    expect(other.recommendation).toBe("ASK");
    const used = decide(bundle({ evidence: [priced], approvals: [approved], usedApprovals: [{ id: "PA-1", line: 1 }] }));
    expect(used.recommendation).toBe("ASK");
    expect(used.authorised.misfit?.kind).toBe("used");
  });

  it("T2 a SENT no-charge promise beats a later INTERNAL 'quote it' note", () => {
    const intent = ev({ effect: "CHARGE_INTENT", authority: "INTERNAL", at: "2026-09-22T10:00:00Z" });
    const promise = ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT", at: "2026-07-12T10:00:00Z" });
    const v = decide(bundle({ evidence: [promise, intent] }));
    expect(v).toMatchObject({ recommendation: "NO_CHARGE", status: "FOUND", committed: { verdict: "INCLUDED" } });
    expect(v.committed.supporting.map((e) => e.commitmentId)).toEqual([promise.commitmentId]);
    expect(v.committed.overridden.map((e) => e.commitmentId)).toEqual([intent.commitmentId]);
  });

  it("T3 a SENT no-charge promise and an ACCEPTED exclusion the line crosses -> CONFLICT citing both", () => {
    const promise = ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT" });
    const clause = ev({ effect: "EXCLUDED", authority: "CLIENT_ACCEPTED", forbids: ["write_external"] });
    const v = decide(bundle({ line: line({ touches: ["write_external"] }), evidence: [promise, clause] }));
    expect(v).toMatchObject({ recommendation: "ASK", status: "CONFLICT", committed: { verdict: "CONFLICT" } });
    expect(v.committed.supporting[0]?.commitmentId).toBe(promise.commitmentId);
    expect(v.committed.conflicting[0]?.commitmentId).toBe(clause.commitmentId);
    expect(v.question).toContain(promise.quote);
    expect(v.question).toContain(clause.quote);
  });

  it("T4 two SENT messages with opposite effects -> CONFLICT", () => {
    const v = decide(
      bundle({
        evidence: [
          ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT" }),
          ev({ effect: "CHARGE_INTENT", authority: "AGENCY_SENT" }),
        ],
      }),
    );
    expect(v).toMatchObject({ recommendation: "ASK", status: "CONFLICT" });
  });

  it("T5 a promise whose condition is pending -> ASK about the condition", () => {
    const v = decide(
      bundle({
        evidence: [
          ev({
            effect: "NO_CHARGE",
            authority: "AGENCY_SENT",
            conditions: [{ id: "COND-Q3", label: "the client approved Q-3", state: "pending", linkId: "REQUIRES-1" }],
          }),
        ],
      }),
    );
    expect(v).toMatchObject({ recommendation: "ASK", status: "UNRESOLVED", committed: { verdict: "CONDITIONAL" } });
    expect(v.question).toBe("Has the client approved Q-3?");
    expect(v.decisiveLinks.map((l) => l.id)).toContain("REQUIRES-1");
  });

  it("a satisfied condition makes the promise binding", () => {
    const v = decide(
      bundle({
        evidence: [
          ev({
            effect: "NO_CHARGE",
            authority: "AGENCY_SENT",
            conditions: [{ id: "COND-Q3", label: "the client approved Q-3", state: "satisfied", linkId: "REQUIRES-1" }],
          }),
        ],
      }),
    );
    expect(v.recommendation).toBe("NO_CHARGE");
  });

  it("a failed condition drops the promise", () => {
    const v = decide(
      bundle({
        evidence: [
          ev({
            effect: "NO_CHARGE",
            authority: "AGENCY_SENT",
            conditions: [{ id: "COND-Q3", label: "the client approved Q-3", state: "failed", linkId: "REQUIRES-1" }],
          }),
        ],
      }),
    );
    expect(v).toMatchObject({ recommendation: "ASK", committed: { verdict: "NONE_FOUND" } });
    expect(v.rulesFired).toContain("F3-condition-failed");
  });

  describe("T6 an accepted exclusion the line crosses -> new work", () => {
    const clause = () => ev({ effect: "EXCLUDED", authority: "CLIENT_ACCEPTED", forbids: ["write_external"] });
    const crossing = line({ changeKind: "new_feature", touches: ["write_external"], hours: 10 });
    it("no approval -> ASK for an owner ruling", () => {
      const v = decide(bundle({ line: crossing, evidence: [clause()] }));
      expect(v).toMatchObject({ recommendation: "ASK", committed: { verdict: "NEW_WORK_AFFIRMED" } });
      expect(v.authorised.kind).toBe("OWNER_RULING_NEEDED");
    });
    it("pending approval -> ASK whether the price is approved", () => {
      const v = decide(bundle({ line: crossing, evidence: [clause()], approvals: [pending] }));
      expect(v.authorised.kind).toBe("PRICE_APPROVAL_PENDING");
      expect(v.recommendation).toBe("ASK");
    });
    it("approved price -> CHARGE", () => {
      const v = decide(bundle({ line: crossing, evidence: [clause()], approvals: [approved] }));
      expect(v).toMatchObject({ recommendation: "CHARGE", status: "FOUND" });
    });
    it("an approval for other work on the same item -> ASK, naming that approval", () => {
      const v = decide(bundle({ line: crossing, evidence: [clause()], approvals: [approvedOtherWork] }));
      expect(v).toMatchObject({ recommendation: "ASK", authorised: { kind: "APPROVAL_MISMATCH" } });
      expect(v.rulesFired).toContain("A5-approval-other-work");
      expect(v.question).toBe('The client approved USD 250 for "listing editing" (M-PA). Does that cover "Do the thing"? If not, quote it first.');
    });
    it("the approved work at another price -> ASK which price stands", () => {
      const v = decide(bundle({ line: { ...crossing, text: "Do the thing for USD 2,500" }, evidence: [clause()], approvals: [approved] }));
      expect(v.recommendation).toBe("ASK");
      expect(v.rulesFired).toContain("A5-approval-other-price");
      expect(v.question).toBe('The client approved USD 250 for "thing" (M-PA), but this line says USD 2500. Which price stands?');
    });
    it("the approved work at the approved price -> CHARGE", () => {
      const v = decide(bundle({ line: { ...crossing, text: "Do the thing for $250" }, evidence: [clause()], approvals: [approved] }));
      expect(v.recommendation).toBe("CHARGE");
    });
    it("an approval an earlier line of the quote already uses -> ASK, never a second charge", () => {
      const v = decide(
        bundle({ line: crossing, evidence: [clause()], approvals: [approved], usedApprovals: [{ id: "PA-1", line: 2 }] }),
      );
      expect(v.recommendation).toBe("ASK");
      expect(v.rulesFired).toContain("A5-approval-used");
      expect(v.question).toBe(
        `The client's USD 250 approval for "thing" (M-PA) already covers line 2 of this quote. Is this more work the client must approve?`,
      );
    });
    it("an approval dated after the check date counts as pending", () => {
      const v = decide(bundle({ line: crossing, evidence: [clause()], approvals: [approved], asOf: "2026-09-01T00:00:00Z" }));
      expect(v.recommendation).toBe("ASK");
    });
    it("an exclusion the line does not cross does not make it new work", () => {
      const v = decide(bundle({ line: line({ touches: ["read"] }), evidence: [clause()] }));
      expect(v.committed.verdict).not.toBe("NEW_WORK_AFFIRMED");
    });
  });

  it("T8 only a client's 'already agreed' claim -> ASK, never CHARGE", () => {
    const v = decide(
      bundle({ evidence: [ev({ effect: "CLAIM_INCLUDED", authority: "CLIENT_REQUEST" })], approvals: [approved] }),
    );
    expect(v).toMatchObject({ recommendation: "ASK", status: "UNRESOLVED", committed: { verdict: "NONE_FOUND" } });
  });

  it("T8 a free promise that exists only in an unsent DRAFT is not binding", () => {
    const v = decide(bundle({ evidence: [ev({ effect: "NO_CHARGE", authority: "AGENCY_DRAFT" })] }));
    expect(v).toMatchObject({ recommendation: "ASK", committed: { verdict: "NONE_FOUND" } });
  });

  it("T9 nothing at all -> ASK", () => {
    const v = decide(bundle());
    expect(v).toMatchObject({ recommendation: "ASK", status: "UNRESOLVED" });
    expect(v.rulesFired).toContain("T9-nothing");
  });
});

describe("review fixes", () => {
  it("a client-accepted charge outranks a sent free promise: CONFLICT, never a silent NO CHARGE", () => {
    const promise = ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT" });
    const accepted = ev({ effect: "CHARGE_INTENT", authority: "CLIENT_ACCEPTED" });
    const v = decide(bundle({ evidence: [promise, accepted] }));
    expect(v).toMatchObject({ recommendation: "ASK", status: "CONFLICT" });
    expect(v.committed.conflicting.map((e) => e.commitmentId)).toEqual([accepted.commitmentId]);
    expect(v.question).toContain(accepted.quote);
  });

  it("a client-accepted inclusion outranks a later agency message saying it will be charged", () => {
    const included = ev({ effect: "INCLUDED", authority: "CLIENT_ACCEPTED" });
    const later = ev({ effect: "CHARGE_INTENT", authority: "AGENCY_SENT", at: "2026-09-01T10:00:00Z" });
    const v = decide(bundle({ evidence: [included, later] }));
    expect(v).toMatchObject({ recommendation: "NO_CHARGE", status: "FOUND" });
    expect(v.committed.overridden.map((e) => e.commitmentId)).toEqual([later.commitmentId]);
  });

  it("a superseded conditional promise does not come back as a question", () => {
    const v = decide(
      bundle({
        evidence: [
          ev({
            effect: "NO_CHARGE",
            authority: "AGENCY_SENT",
            supersededAt: "2026-09-01T00:00:00Z",
            conditions: [{ id: "K", label: "the client approved Q-3", state: "pending", linkId: "REQ" }],
          }),
        ],
      }),
    );
    expect(v.committed.verdict).not.toBe("CONDITIONAL");
    expect(v.question ?? "").not.toContain("Q-3");
  });

  it("an unsent draft with a condition never decides the line, even when it is older", () => {
    const draft = ev({
      effect: "NO_CHARGE",
      authority: "AGENCY_DRAFT",
      at: "2026-06-01T10:00:00Z",
      conditions: [{ id: "D", label: "the draft condition holds", state: "pending", linkId: "REQ-D" }],
    });
    const sent = ev({
      effect: "NO_CHARGE",
      authority: "AGENCY_SENT",
      at: "2026-08-14T10:00:00Z",
      conditions: [{ id: "Q3", label: "the client approved Q-3", state: "pending", linkId: "REQ-Q3" }],
    });
    const v = decide(bundle({ evidence: [draft, sent] }));
    expect(v.committed.supporting.map((e) => e.commitmentId)).toEqual([sent.commitmentId]);
    expect(v.question).toBe("Has the client approved Q-3?");
  });
});

describe("filters", () => {
  it("evidence dated after the check date is ignored", () => {
    const v = decide(
      bundle({ asOf: "2026-07-01T00:00:00Z", evidence: [ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT", at: "2026-07-12T10:00:00Z" })] }),
    );
    expect(v.recommendation).toBe("ASK");
    expect(v.rulesFired).toContain("F1-time");
  });

  it("a commitment that does not cover the line's change kind is shown as out of scope", () => {
    const e = ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT", covers: ["design_tweak"] });
    const v = decide(bundle({ line: line({ changeKind: "backend" }), evidence: [e] }));
    expect(v.committed.outOfScope.map((x) => x.commitmentId)).toEqual([e.commitmentId]);
    expect(v.recommendation).toBe("ASK");
  });

  it("a promise superseded on or before the check date is dropped; later supersession is not", () => {
    const promise = ev({ effect: "NO_CHARGE", authority: "AGENCY_SENT", supersededAt: "2026-09-01T00:00:00Z", supersededBy: "CO-1" });
    const priced = ev({ effect: "PRICED", authority: "CLIENT_ACCEPTED", at: "2026-09-01T00:00:00Z" });
    expect(decide(bundle({ evidence: [promise, priced], approvals: [approved] })).recommendation).toBe("CHARGE");
    const early = decide(bundle({ asOf: "2026-08-01T00:00:00Z", evidence: [promise, priced], approvals: [approved] }));
    expect(early.recommendation).toBe("NO_CHARGE");
  });
});

describe("authorisation by policy", () => {
  it("a standing policy covers a small design tweak -> NO CHARGE, FOUND", () => {
    const v = decide(bundle({ line: line({ hours: 1.5 }), policies: [smallTweaks] }));
    expect(v).toMatchObject({ recommendation: "NO_CHARGE", status: "FOUND", authorised: { kind: "POLICY" } });
  });
  it("the policy does not cover backend work", () => {
    const v = decide(bundle({ line: line({ changeKind: "backend", hours: 1 }), policies: [smallTweaks] }));
    expect(v.recommendation).toBe("ASK");
    expect(v.authorised.kind).toBe("OWNER_RULING_NEEDED");
  });
});

describe("unresolved lines", () => {
  it("an unlinked name asks whether it is the closest item", () => {
    const v = decide(
      bundle({
        resolution: {
          kind: "unlinked",
          phrase: "new dashboard",
          aliasId: "A-NEW",
          candidates: [{ deliverableId: "D", deliverableName: "Clinic dashboard", viaAlias: "Clinic dashboard", linkId: "N" }],
        },
      }),
    );
    expect(v.question).toBe('Is "new dashboard" the same item as Clinic dashboard?');
  });
  it("an ambiguous line names every candidate", () => {
    const v = decide(
      bundle({
        resolution: {
          kind: "ambiguous",
          candidates: [
            { deliverableId: "W", deliverableName: "Booking widget", viaAlias: "booking widget", linkId: "N1" },
            { deliverableId: "E", deliverableName: "Booking confirmation emails", viaAlias: "booking emails", linkId: "N2" },
          ],
        },
      }),
    );
    expect(v.question).toContain("Booking widget");
    expect(v.question).toContain("Booking confirmation emails");
  });
});

describe("property: CHARGE needs priced or affirmed new work, an approved price, and FOUND", () => {
  function rng(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const EFFECTS: Effect[] = ["NO_CHARGE", "INCLUDED", "EXCLUDED", "LIMIT", "PRICED", "CHARGE_INTENT", "CLAIM_INCLUDED"];
  const AUTHS: Authority[] = ["CLIENT_ACCEPTED", "AGENCY_SENT", "CLIENT_REQUEST", "AGENCY_DRAFT", "INTERNAL"];
  const KINDS = ["design_tweak", "new_feature", "backend"] as const;
  const STATES = ["satisfied", "pending", "failed"] as const;

  it("holds over 2000 seeded random bundles", () => {
    const r = rng(20261207);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const seen = { CHARGE: 0, NO_CHARGE: 0, ASK: 0 };
    for (let i = 0; i < 2000; i++) {
      const evidence = Array.from({ length: Math.floor(r() * 5) }, () =>
        ev({
          effect: pick(EFFECTS),
          authority: pick(AUTHS),
          at: `2026-${pick(["06", "08", "10", "11"])}-01T10:00:00Z`,
          covers: KINDS.filter(() => r() < 0.7),
          forbids: r() < 0.5 ? ["write_external"] : [],
          conditions: r() < 0.3 ? [{ id: "K", label: "something happened", state: pick(STATES), linkId: "REQ" }] : [],
          ...(r() < 0.2 ? { supersededAt: "2026-09-01T00:00:00Z" } : {}),
        }),
      );
      // Often something the client accepted that could make the line paid work,
      // so CHARGE is common enough for the property to bite.
      if (r() < 0.4) {
        evidence.push(
          ev({
            effect: pick(["PRICED", "LIMIT", "EXCLUDED"] as const),
            authority: "CLIENT_ACCEPTED",
            covers: [...KINDS],
            forbids: ["write_external"],
          }),
        );
      }
      const b = bundle({
        line: line({
          text: pick([
            "Do the thing",
            "Do the thing",
            "Do the thing",
            "Do the thing",
            "Do the thing for USD 250",
            "Do the thing for USD 250",
            "Do the thing for USD 2500",
            "Do the thing for CAD 250",
            "Do the thing for USD 250 per month",
            "Do the thing for USD 250 plus USD 2000",
          ]),
          changeKind: pick(KINDS),
          touches: r() < 0.5 ? ["write_external"] : [],
          hours: 1 + Math.floor(r() * 10),
        }),
        resolution: r() < 0.85 ? ONE : { kind: "none", candidates: [] },
        evidence,
        approvals: r() < 0.7 ? [pick([approved, approved, approved, approvedOtherWork, pending])] : [],
        policies: r() < 0.3 ? [smallTweaks] : [],
      });
      const v = decide(b);
      seen[v.recommendation] += 1;
      if (v.recommendation === "CHARGE") {
        expect(["PRICED", "NEW_WORK_AFFIRMED"]).toContain(v.committed.verdict);
        expect(v.authorised.kind).toBe("PRICE_APPROVED");
        expect(v.status).toBe("FOUND");
        expect(b.resolution.kind).toBe("one");
        // Something the client accepted must stand behind every charge.
        const accepted = v.committed.supporting.some((e) => e.authority === "CLIENT_ACCEPTED");
        expect(accepted).toBe(true);
        // And an approval that fits the line, whatever the path (a priced change order
        // included): the work the client named, at exactly the price the client
        // approved, once, with no recurring terms the client never approved.
        expect(v.authorised.approval?.work).toBe("thing");
        expect(b.line.text).not.toMatch(/2500|CAD|per month|plus/);
      }
    }
    // The property must not hold vacuously: the generator produces all three answers.
    expect(seen.CHARGE).toBeGreaterThan(30);
    expect(seen.NO_CHARGE).toBeGreaterThan(20);
    expect(seen.ASK).toBeGreaterThan(20);
    console.log("property test outcomes:", JSON.stringify(seen));
  });
});
