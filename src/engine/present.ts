// A verdict as the page and agents receive it: with the evidence graph around
// its item and, when the answer is a question, where the conversation stands.
// Used by the Node.js server and by the browser build alike.
import type { Store } from "../graph/store.ts";
import { evidenceGraph } from "./evidence-graph.ts";
import { whereItStands } from "./thread.ts";
import type { EvidenceGraph, Verdict, WhereItStands } from "./types.ts";

export type PresentedVerdict = Verdict & { graph: EvidenceGraph | null; whereItStands: WhereItStands | null };

export function present(store: Store, v: Verdict, asOf: string): PresentedVerdict {
  return {
    ...v,
    graph: v.resolution.kind === "one" ? evidenceGraph(store, v.resolution.deliverableId, asOf) : null,
    whereItStands: whereItStands(store, v, asOf),
  };
}
