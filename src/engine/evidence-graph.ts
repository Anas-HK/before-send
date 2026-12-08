// The evidence neighbourhood of one deliverable: every name, commitment,
// source message, speaker, agreement clause, condition and price approval
// connected to it, with the links between them. The browser draws this graph;
// the edge-removal experiment removes each of these links in turn.
import type { Store } from "../graph/store.ts";
import { day, dt, iso } from "../graph/time.ts";

import type { EvidenceGraph, EvidenceLink, EvidenceNode } from "./types.ts";
export type { EvidenceGraph, EvidenceLink, EvidenceNode };

// Every link around the item, as one statement: each branch returns a node, a
// link and the node at its other end; result.graph() then hands back each node
// and link once, however many branches reached it. Every branch keeps only what
// had been said by $asOf: a name once it is in use, a message once it was
// written, a promise once the message or agreement it was quoted from was sent,
// an approval once the client wrote it.
//
// A commitment's moment: its message's date or, for an agreement clause, the
// date the agreement was sent.
const SAID = `MATCH (a)-[:FROM]->(src)
   OPTIONAL MATCH (src)-[:PART_OF]->(:Document)-[:SENT_IN]->(sent:Message)
   WITH a, l, b, coalesce(src.at, sent.at) AS said WHERE said <= $asOf`;
const NEIGHBOURHOOD = [
  `MATCH (a:Alias)-[l:NAMES]->(b:Deliverable {id: $d}) WHERE l.validFrom <= $asOf RETURN a, l, b`,
  `MATCH (a:Alias)-[n:NAMES]->(:Deliverable {id: $d}) WHERE n.validFrom <= $asOf
   MATCH (a)-[l:FROM]->(b:Message) WHERE b.at <= $asOf RETURN a, l, b`,
  `MATCH (a:Commitment)-[l:ABOUT]->(b:Deliverable {id: $d}) ${SAID} RETURN a, l, b`,
  `MATCH (a:Commitment)-[:ABOUT]->(:Deliverable {id: $d}) MATCH (a)-[l:FROM|REQUIRES]->(b) ${SAID} RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(a:Message)-[l:BY]->(b) WHERE a.at <= $asOf RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(a:Clause)-[l:PART_OF]->(b:Document)-[:SENT_IN]->(s:Message) WHERE s.at <= $asOf RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(:Clause)-[:PART_OF]->(a:Document)-[l:SENT_IN|ACCEPTED_IN]->(b:Message)
   WHERE b.at <= $asOf RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(:Clause)-[:PART_OF]->(:Document)-[:SENT_IN|ACCEPTED_IN]->(a:Message)-[l:BY]->(b)
   WHERE a.at <= $asOf RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:REQUIRES]->(a:Condition)-[l:SATISFIED_BY|FAILED_BY]->(b:Message) WHERE b.at <= $asOf RETURN a, l, b`,
  // Who wrote the message that settled a condition: only the side that can
  // confirm a condition settles it, so this link decides too.
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:REQUIRES]->(:Condition)-[:SATISFIED_BY|FAILED_BY]->(a:Message)-[l:BY]->(b) WHERE a.at <= $asOf RETURN a, l, b`,
  `MATCH (a:PriceApproval)-[l:FOR]->(b:Deliverable {id: $d})
   MATCH (a)-[:FROM]->(m:Message) WHERE m.at <= $asOf RETURN a, l, b`,
  `MATCH (a:PriceApproval)-[:FOR]->(:Deliverable {id: $d})
   MATCH (a)-[l:FROM]->(b:Message) WHERE b.at <= $asOf RETURN a, l, b`,
  `MATCH (pa:PriceApproval)-[:FOR]->(:Deliverable {id: $d})
   MATCH (pa)-[:FROM]->(a:Message)-[l:BY]->(b) WHERE a.at <= $asOf RETURN a, l, b`,
].join("\nUNION ALL\n");

/** With no moment given: the whole neighbourhood. */
const ALWAYS = "9999-12-31T23:59:59Z";

type Entity = { labels: string[]; properties: Record<string, unknown> };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-07-12" -> "12 Jul" */
function shortDay(isoDay: string): string {
  if (!isoDay) return "";
  const [, m, d] = isoDay.split("-").map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]}`;
}

function nodeOf(e: Entity): EvidenceNode {
  const p = e.properties;
  const kind = e.labels[0] ?? "Node";
  const id = p.id as string;
  const date = p.at != null ? day(iso(p.at)) : "";
  let label: string;
  switch (kind) {
    case "Alias":
      label = `"${p.text as string}"`;
      break;
    case "Deliverable":
    case "Party":
      label = p.name as string;
      break;
    case "Commitment":
      label = `"${p.quote as string}"`;
      break;
    case "Message": {
      const status: Record<string, string> = {
        SENT: "sent",
        CLIENT: "from the client",
        DRAFT: "draft, never sent",
        INTERNAL: "internal note",
      };
      label = `${id}, ${status[p.status as string] ?? String(p.status)}, ${shortDay(date)}`;
      break;
    }
    case "Clause":
      label = p.label as string;
      break;
    case "Document":
      label = p.title as string;
      break;
    case "Condition":
      label = `if ${p.label as string}`;
      break;
    case "PriceApproval":
      label = `${p.currency as string} ${String(p.amount)} approved`;
      break;
    default:
      label = id;
  }
  return { id, kind, label };
}

export function evidenceGraph(store: Store, deliverableId: string, asOf: string = ALWAYS): EvidenceGraph {
  const g = store.graph(NEIGHBOURHOOD, { d: deliverableId, asOf: dt(asOf) });
  // Links name their ends by element id; the page and the what-if use stable ids.
  const stableId = new Map(g.nodes.map((n) => [n.elementId, n.properties.id as string]));
  const nodes = g.nodes.map((n) => nodeOf(n));
  const links: EvidenceLink[] = g.relationships.map((r) => ({
    id: r.properties.id as string,
    type: r.type,
    from: stableId.get(r.startElementId)!,
    to: stableId.get(r.endElementId)!,
  }));
  const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);
  return { nodes: nodes.sort(byId), links: links.sort(byId) };
}

export function linkLabel(g: EvidenceGraph, link: EvidenceLink): string {
  const name = (id: string) => g.nodes.find((n) => n.id === id)?.label ?? id;
  return `${name(link.from)} ${link.type} ${name(link.to)}`;
}
