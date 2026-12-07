// The evidence neighbourhood of one deliverable: every name, commitment,
// source message, speaker, agreement clause, condition and price approval
// connected to it, with the links between them. The browser draws this graph;
// the edge-removal experiment removes each of these links in turn.
import type { Store } from "../graph/db.ts";
import { CypherDateTime } from "@relate/relate";
import { day, iso } from "../graph/time.ts";

export interface EvidenceNode {
  id: string;
  kind: string;
  label: string;
}

export interface EvidenceLink {
  id: string;
  type: string;
  from: string;
  to: string;
}

export interface EvidenceGraph {
  nodes: EvidenceNode[];
  links: EvidenceLink[];
}

const NEIGHBOURHOOD: readonly string[] = [
  `MATCH (a:Alias)-[l:NAMES]->(d:Deliverable {id: $d}) RETURN a, l, d AS b`,
  `MATCH (a:Alias)-[:NAMES]->(:Deliverable {id: $d}) MATCH (a)-[l:FROM]->(b) RETURN a, l, b`,
  `MATCH (a:Commitment)-[l:ABOUT]->(d:Deliverable {id: $d}) RETURN a, l, d AS b`,
  `MATCH (a:Commitment)-[:ABOUT]->(:Deliverable {id: $d}) MATCH (a)-[l:FROM|REQUIRES]->(b) RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d}) MATCH (k)-[:FROM]->(a:Message)-[l:BY]->(b) RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d}) MATCH (k)-[:FROM]->(a:Clause)-[l:PART_OF]->(b) RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(:Clause)-[:PART_OF]->(a:Document)-[l:SENT_IN|ACCEPTED_IN]->(b) RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:FROM]->(:Clause)-[:PART_OF]->(:Document)-[:SENT_IN|ACCEPTED_IN]->(a:Message)-[l:BY]->(b) RETURN a, l, b`,
  `MATCH (k:Commitment)-[:ABOUT]->(:Deliverable {id: $d})
   MATCH (k)-[:REQUIRES]->(a:Condition)-[l:SATISFIED_BY|FAILED_BY]->(b) RETURN a, l, b`,
  `MATCH (a:PriceApproval)-[l:FOR]->(d:Deliverable {id: $d}) RETURN a, l, d AS b`,
  `MATCH (a:PriceApproval)-[:FOR]->(:Deliverable {id: $d}) MATCH (a)-[l:FROM]->(b) RETURN a, l, b`,
  `MATCH (pa:PriceApproval)-[:FOR]->(:Deliverable {id: $d}) MATCH (pa)-[:FROM]->(a:Message)-[l:BY]->(b) RETURN a, l, b`,
];

type Entity = { labels: string[]; properties: Record<string, unknown> };

function nodeOf(e: Entity): EvidenceNode {
  const p = e.properties;
  const kind = e.labels[0] ?? "Node";
  const id = p.id as string;
  const date = p.at instanceof CypherDateTime ? day(iso(p.at)) : "";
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
    case "Message":
      label = `${id}, ${p.status as string}, ${date}`;
      break;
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

export function evidenceGraph(store: Store, deliverableId: string): EvidenceGraph {
  const nodes = new Map<string, EvidenceNode>();
  const links = new Map<string, EvidenceLink>();
  for (const q of NEIGHBOURHOOD) {
    for (const r of store.run(q, { d: deliverableId })) {
      const a = nodeOf(r.a as Entity);
      const b = nodeOf(r.b as Entity);
      const l = r.l as { type: string; properties: Record<string, unknown> };
      nodes.set(a.id, a);
      nodes.set(b.id, b);
      const id = l.properties.id as string;
      links.set(id, { id, type: l.type, from: a.id, to: b.id });
    }
  }
  const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);
  return { nodes: [...nodes.values()].sort(byId), links: [...links.values()].sort(byId) };
}

export function linkLabel(g: EvidenceGraph, link: EvidenceLink): string {
  const name = (id: string) => g.nodes.find((n) => n.id === id)?.label ?? id;
  return `${name(link.from)} ${link.type} ${name(link.to)}`;
}
