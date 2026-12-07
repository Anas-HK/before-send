// Where a question stands: the replies that followed the deciding message,
// through reply links of any length, up to the check date.
import { describe, it, expect, beforeAll } from "vitest";
import { openStore, type Store } from "../src/graph/db.ts";
import { checkQuote } from "../src/engine/check.ts";
import { repliesAfter, whereItStands } from "../src/engine/thread.ts";
import { COMMITTED_STORE } from "../src/paths.ts";

let store: Store;
beforeAll(() => {
  store = openStore(COMMITTED_STORE, { readOnly: true });
});

describe("where a question stands", () => {
  it("follows the reply chain after the Q-3 promise, in time order", () => {
    const r = repliesAfter(store, "M-0814", "2026-10-05T10:00:00Z");
    expect(r.map((m) => [m.id, m.speaker])).toEqual([
      ["M-0820", "Mara Quinn"],
      ["M-0909", "Mara Quinn"],
      ["M-1001", "Sam Ortiz"],
    ]);
    expect(r[1]!.text).toContain("Still thinking about Q-3.");
  });

  it("stops at the check date", () => {
    expect(repliesAfter(store, "M-0814", "2026-09-01T00:00:00Z").map((m) => m.id)).toEqual(["M-0820"]);
  });

  it("line 3's question comes with the thread and says the client has not replied", () => {
    const v = checkQuote(store, "Q-DEMO").verdicts[2]!;
    const w = whereItStands(store, v, "2026-10-05T10:00:00Z")!;
    expect(w.after).toBe("M-0814");
    expect(w.messages.map((m) => m.id)).toEqual(["M-0820", "M-0909", "M-1001"]);
    expect(w.summary).toBe("Sam Ortiz wrote last, on 1 Oct 2026; no reply from the client yet.");
  });

  it("an answer that is not a question needs no thread", () => {
    const [v1, v2] = checkQuote(store, "Q-DEMO").verdicts;
    expect(whereItStands(store, v1!, "2026-10-05T10:00:00Z")).toBeNull();
    expect(whereItStands(store, v2!, "2026-10-05T10:00:00Z")).toBeNull();
  });
});
