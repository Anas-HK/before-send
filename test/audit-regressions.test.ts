// Regression checks from the 7 Dec audit. Each builds a copy of the story with
// one fact weakened, seeds it straight into a fresh store (bypassing the story
// validator, to prove the engine itself refuses), and checks the answer. The
// validator must also reject each weakened story before it can be seeded.
import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore, copyStoreToTemp } from "../src/graph/db.ts";
import { readSource, seedStore, type FactsIn, type MessageIn } from "../src/graph/seed.ts";
import { validateStory } from "../src/graph/validate-story.ts";
import { checkQuote, whatIfCheck } from "../src/engine/check.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

const STORY = fileURLToPath(new URL("../data/story", import.meta.url));

type Source = { messages: MessageIn[]; facts: FactsIn };

function story(): Source {
  return structuredClone(readSource(STORY));
}

function msg(src: Source, id: string): MessageIn {
  const m = src.messages.find((x) => x.id === id);
  if (!m) throw new Error(`no message ${id}`);
  return m;
}

/** Seed a weakened story without the validator and check the demo quote. */
function verdicts(src: Source) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), "bs-audit-")), "store"));
  seedStore(store, src);
  return checkQuote(store, "Q-DEMO").verdicts;
}

function turnIntoAgencyDraft(src: Source, id: string) {
  const m = msg(src, id);
  m.status = "DRAFT";
  m.from = "P-SAM";
}

describe("audit regression 1: an unsent price approval cannot authorize CHARGE", () => {
  const src = story();
  turnIntoAgencyDraft(src, "M-1002");

  it("the validator rejects the weakened story", () => {
    expect(validateStory(src.messages, src.facts).some((p) => p.includes("PA-LIST"))).toBe(true);
  });

  it("the engine answers ASK, not CHARGE, for line 2", () => {
    const v = verdicts(src)[1]!;
    expect(v.recommendation).toBe("ASK");
    expect(v.authorised.kind).not.toBe("PRICE_APPROVED");
  });
});

describe("audit regression 2: a draft agreement or draft acceptance cannot establish accepted scope", () => {
  it("an acceptance that is only an agency draft: validator rejects, engine answers ASK", () => {
    const src = story();
    turnIntoAgencyDraft(src, "M-0610");
    expect(validateStory(src.messages, src.facts).some((p) => p.includes("SA-1"))).toBe(true);
    const v = verdicts(src)[1]!;
    expect(v.recommendation).toBe("ASK");
    expect(v.committed.supporting.every((e) => e.authority !== "CLIENT_ACCEPTED")).toBe(true);
  });

  it("an agreement that was only drafted, never sent: validator rejects, engine answers ASK", () => {
    const src = story();
    msg(src, "M-0605").status = "DRAFT";
    expect(validateStory(src.messages, src.facts).some((p) => p.includes("SA-1"))).toBe(true);
    const v = verdicts(src)[1]!;
    expect(v.recommendation).toBe("ASK");
  });
});

describe("audit regression 3: an agency note cannot satisfy the client's Q-3 approval", () => {
  function withSettlement(message: MessageIn): Source {
    const src = story();
    src.messages.push(message);
    src.messages.sort((a, b) => a.at.localeCompare(b.at));
    src.facts.conditions = (src.facts.conditions ?? []).map((c) =>
      c.id === "COND-Q3" ? { ...c, satisfiedBy: message.id } : c,
    );
    return src;
  }

  it("an internal agency note claiming approval leaves line 3 at ASK, and the validator rejects it", () => {
    const src = withSettlement({
      id: "M-1004",
      at: "2026-10-04T09:00:00Z",
      channel: "internal",
      status: "INTERNAL",
      from: "P-SAM",
      threadId: "T-INT",
      text: "Mara said on the phone that Q-3 is fine.",
    });
    expect(validateStory(src.messages, src.facts).some((p) => p.includes("COND-Q3"))).toBe(true);
    const v = verdicts(src)[2]!;
    expect(v.recommendation).toBe("ASK");
    expect(v.question).toBe("Has the client approved the SMS quote (Q-3)?");
  });

  it("control: the client's own approval does settle it, so line 3 becomes NO CHARGE", () => {
    const src = withSettlement({
      id: "M-1004",
      at: "2026-10-04T09:00:00Z",
      channel: "email",
      status: "CLIENT",
      from: "P-MARA",
      threadId: "T-SMS",
      text: "Approved Q-3, go ahead with the SMS reminders.",
    });
    expect(validateStory(src.messages, src.facts)).toEqual([]);
    expect(verdicts(src)[2]!.recommendation).toBe("NO_CHARGE");
  });
});

describe("audit regression 4: removing the condition link leaves line 3 at ASK", () => {
  const store = openStore(copyStoreToTemp(COMMITTED_STORE, "audit-4"));

  it("shows the full conditional sentence as the evidence", () => {
    const [v] = checkQuote(store, "Q-DEMO", { line: 3 }).verdicts;
    expect(v!.committed.supporting[0]!.quote).toBe(
      "If you approve the SMS quote (Q-3) we'll do the WhatsApp template tweak free.",
    );
  });

  it("without the REQUIRES link the answer stays ASK and names the condition the promise states", () => {
    const w = whatIfCheck(store, "Q-DEMO", "REQUIRES-C-WA-FREE-COND-Q3", { line: 3 });
    const after = w.without.verdicts[0]!;
    expect(after.recommendation).toBe("ASK");
    expect(after.question).toContain("If you approve the SMS quote (Q-3)");
    expect(w.explanations[0]).toContain("still ASK");
    expect(w.afterRollback.verdicts[0]!.recommendation).toBe("ASK");
  });
});
