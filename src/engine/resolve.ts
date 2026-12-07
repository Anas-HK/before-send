// Resolve a quote line to one deliverable. The ONLY route is an Alias node
// joined to a Deliverable by a NAMES link valid on the check date. The
// deliverable's own text is never searched, so removing a NAMES link really
// removes the route.
import type { Store } from "../graph/store.ts";
import { dt } from "../graph/time.ts";
import { aliasCovers, buildFtQuery, overlap } from "./text.ts";
import type { Candidate, Resolution } from "./types.ts";

export interface AliasHit {
  aliasId: string;
  aliasText: string;
  score: number;
  /** null when the alias has no NAMES link valid on the check date. */
  linkId: string | null;
  deliverableId: string | null;
  deliverableName: string | null;
}

export function searchAliases(store: Store, lineText: string, asOf: string): AliasHit[] {
  const q = buildFtQuery(lineText);
  if (q === null) return [];
  return store
    .run(
      // A name exists only from the message it first appears in: before that
      // day nobody had used it, so the checker does not know it.
      `MATCH (a:Alias)
       SEARCH a IN (FULLTEXT INDEX alias_text FOR $q LIMIT 25) SCORE AS score
       OPTIONAL MATCH (a)-[:FROM]->(first:Message)
       WITH a, score, first WHERE first IS NULL OR first.at <= $asOf
       OPTIONAL MATCH (a)-[n:NAMES]->(d:Deliverable) WHERE n.validFrom <= $asOf
       RETURN a.id AS aliasId, a.text AS aliasText, score,
              n.id AS linkId, d.id AS deliverableId, d.name AS deliverableName`,
      { q, asOf: dt(asOf) },
    )
    .map((r) => ({
      aliasId: r.aliasId as string,
      aliasText: r.aliasText as string,
      score: Number(r.score),
      linkId: (r.linkId as string | null) ?? null,
      deliverableId: (r.deliverableId as string | null) ?? null,
      deliverableName: (r.deliverableName as string | null) ?? null,
    }));
}

function partialCandidates(lineText: string, hits: AliasHit[]): Candidate[] {
  const best = new Map<string, { c: Candidate; overlap: number; score: number }>();
  for (const h of hits) {
    if (!h.linkId || !h.deliverableId || !h.deliverableName) continue;
    const o = overlap(h.aliasText, lineText);
    if (o === 0) continue;
    const prev = best.get(h.deliverableId);
    if (!prev || o > prev.overlap || (o === prev.overlap && h.score > prev.score)) {
      best.set(h.deliverableId, {
        c: {
          deliverableId: h.deliverableId,
          deliverableName: h.deliverableName,
          viaAlias: h.aliasText,
          linkId: h.linkId,
        },
        overlap: o,
        score: h.score,
      });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.overlap - a.overlap || b.score - a.score)
    .map((x) => x.c);
}

/** Pure decision over search hits; unit-tested without a store. */
export function chooseResolution(lineText: string, hits: AliasHit[]): Resolution {
  const covering = hits.filter((h) => aliasCovers(h.aliasText, lineText));
  const linked = covering.filter((h) => h.linkId && h.deliverableId);

  const byDeliverable = new Map<string, AliasHit[]>();
  for (const h of linked) {
    const list = byDeliverable.get(h.deliverableId!) ?? [];
    list.push(h);
    byDeliverable.set(h.deliverableId!, list);
  }

  if (byDeliverable.size === 1) {
    const [deliverableId, via] = [...byDeliverable.entries()][0]!;
    return {
      kind: "one",
      deliverableId,
      deliverableName: via[0]!.deliverableName!,
      via: via
        .sort((a, b) => b.aliasText.length - a.aliasText.length)
        .map((h) => ({ aliasId: h.aliasId, aliasText: h.aliasText, linkId: h.linkId! })),
    };
  }
  if (byDeliverable.size > 1) {
    return {
      kind: "ambiguous",
      candidates: [...byDeliverable.values()].map((list) => ({
        deliverableId: list[0]!.deliverableId!,
        deliverableName: list[0]!.deliverableName!,
        viaAlias: list[0]!.aliasText,
        linkId: list[0]!.linkId!,
      })),
    };
  }

  const candidates = partialCandidates(lineText, hits);
  const orphan = covering
    .filter((h) => !h.linkId)
    .sort((a, b) => b.aliasText.length - a.aliasText.length)[0];
  if (orphan) {
    return { kind: "unlinked", phrase: orphan.aliasText, aliasId: orphan.aliasId, candidates };
  }
  return { kind: "none", candidates };
}

export function resolveLine(store: Store, lineText: string, asOf: string): Resolution {
  return chooseResolution(lineText, searchAliases(store, lineText, asOf));
}
