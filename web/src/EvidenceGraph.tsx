// The evidence graph around one quote line's item, drawn with Cytoscape.js.
// By default it shows the path from the line to the evidence that decides it
// (in ink), the item's other names and any outranked evidence (faded). A
// toggle shows every link around the item. A link removed in a what-if is
// drawn dashed red and is always shown.
import { useEffect, useMemo, useRef, useState } from "react";
import cytoscape from "cytoscape";
import type { EvidenceGraph as Graph, Verdict } from "./api.ts";

const INK = "#1D2B3A";
const FONT = "Atkinson Hyperlegible, system-ui, sans-serif";
const FONT_PX = 14;
const LINE_PX = 18;
const PAD = 9;
const MAX_TEXT = 150;

const TONE: Record<Verdict["recommendation"], { solid: string; tint: string }> = {
  NO_CHARGE: { solid: "#1E5AA8", tint: "#DCE8F8" },
  CHARGE: { solid: "#5B3C8C", tint: "#E9E1F5" },
  ASK: { solid: "#7A5C00", tint: "#FFF4B8" },
};

const VERB: Record<string, string> = {
  NAMES: "names",
  ABOUT: "about",
  FROM: "quoted from",
  BY: "written by",
  PART_OF: "part of",
  SENT_IN: "sent in",
  ACCEPTED_IN: "accepted in",
  FOR: "approval for",
  REQUIRES: "only if",
  SATISFIED_BY: "met by",
  FAILED_BY: "ruled out by",
  MATCHES: "matches",
};

let measureCtx: CanvasRenderingContext2D | null = null;

/** Wrap a label to MAX_TEXT pixels and return it with the node size it needs. */
function layoutLabel(label: string, bold: boolean): { text: string; w: number; h: number } {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  const ctx = measureCtx!;
  ctx.font = `${bold ? "700 " : ""}${FONT_PX}px ${FONT}`;
  const words = label.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > MAX_TEXT && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown[2] = `${shown[2]}...`;
  const width = Math.max(...shown.map((l) => ctx.measureText(l).width));
  return { text: shown.join("\n"), w: Math.ceil(width) + PAD * 2, h: shown.length * LINE_PX + PAD * 2 };
}

interface Props {
  graph: Graph;
  verdict: Verdict;
  removedLinkId: string | null;
}

type Placed = { id: string; kind: string; w: number; h: number; onPath: boolean };

/**
 * Rows read top to bottom: the line, its names, the item, what was promised
 * or approved, where it was said, the agreement it belongs to, the messages
 * that sent and accepted it, and who wrote them.
 */
function rowOf(n: Placed, sentOrAccepted: Set<string>): number {
  switch (n.kind) {
    case "Line":
      return 0;
    case "Alias":
      return 1;
    case "Deliverable":
      return 2;
    case "Commitment":
    case "PriceApproval":
      return 3;
    case "Clause":
    case "Condition":
      return 4;
    case "Message":
      return sentOrAccepted.has(n.id) ? 6 : 4;
    case "Document":
      return 5;
    default:
      return 7;
  }
}

/** Place nodes in rows, each row ordered to sit under the nodes it links to. */
function placeRows(nodes: Placed[], links: { from: string; to: string; type: string }[]) {
  const sentOrAccepted = new Set(links.filter((l) => l.type === "SENT_IN" || l.type === "ACCEPTED_IN").map((l) => l.to));
  const rows = new Map<number, Placed[]>();
  for (const n of nodes) {
    const r = rowOf(n, sentOrAccepted);
    rows.set(r, [...(rows.get(r) ?? []), n]);
  }
  const neighbours = new Map<string, string[]>();
  for (const l of links) {
    neighbours.set(l.from, [...(neighbours.get(l.from) ?? []), l.to]);
    neighbours.set(l.to, [...(neighbours.get(l.to) ?? []), l.from]);
  }
  const ROW_GAP = 38;
  const COL_GAP = 14;
  const pos: Record<string, { x: number; y: number }> = {};
  let y = 0;
  let width = 0;
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    // Order by the mean x of already-placed neighbours, path nodes first on ties.
    const meanX = (n: Placed) => {
      const xs = (neighbours.get(n.id) ?? []).map((id) => pos[id]?.x).filter((x): x is number => x !== undefined);
      return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
    };
    const row = rows.get(r)!.sort((a, b) => meanX(a) - meanX(b) || Number(b.onPath) - Number(a.onPath) || a.id.localeCompare(b.id));
    const rowWidth = row.reduce((s, n) => s + n.w, 0) + COL_GAP * (row.length - 1);
    const rowHeight = Math.max(...row.map((n) => n.h));
    let x = -rowWidth / 2;
    for (const n of row) {
      pos[n.id] = { x: x + n.w / 2, y: y + rowHeight / 2 };
      x += n.w + COL_GAP;
    }
    width = Math.max(width, rowWidth);
    y += rowHeight + ROW_GAP;
  }
  return { pos, width, height: y - ROW_GAP };
}

export function EvidenceGraph({ graph, verdict, removedLinkId }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const [showAll, setShowAll] = useState(false);
  const item = verdict.resolution.kind === "one" ? verdict.resolution.deliverableName : "the item";

  // Which nodes are on the deciding path, and which are shown at all.
  const { path, shown } = useMemo(() => {
    const kindOf = new Map(graph.nodes.map((n) => [n.id, n.kind]));
    const via = verdict.resolution.kind === "one" ? verdict.resolution.via : [];
    const path = new Set<string>(["__line", ...via.map((v) => v.aliasId)]);
    if (verdict.resolution.kind === "one") path.add(verdict.resolution.deliverableId);
    for (const e of [...verdict.committed.supporting, ...verdict.committed.conflicting]) path.add(e.commitmentId);
    const decisive = new Set(verdict.decisiveLinks.map((l) => l.id));
    // Grow the path along decisive links, and outward from path nodes along
    // the links that say where evidence came from (never from a name to its
    // first message: that provenance is context, not decision).
    const FOLLOW = ["FROM", "PART_OF", "ACCEPTED_IN", "SENT_IN", "REQUIRES", "SATISFIED_BY", "FAILED_BY"];
    let grew = true;
    while (grew) {
      grew = false;
      for (const l of graph.links) {
        if (path.has(l.from) && path.has(l.to)) continue;
        const outward = path.has(l.from) && FOLLOW.includes(l.type) && kindOf.get(l.from) !== "Alias";
        if (decisive.has(l.id) || outward) {
          path.add(l.from);
          path.add(l.to);
          grew = true;
        }
      }
    }

    const shown = new Set(path);
    for (const n of graph.nodes) if (n.kind === "Alias" || n.kind === "Deliverable") shown.add(n.id);
    for (const e of verdict.committed.overridden) shown.add(e.commitmentId);
    for (const l of graph.links) {
      if (l.type === "FROM" && shown.has(l.from) && kindOf.get(l.from) === "Commitment") shown.add(l.to);
    }
    return { path, shown };
  }, [graph, verdict]);

  useEffect(() => {
    if (!box.current) return;
    const tone = TONE[verdict.recommendation];
    const via = verdict.resolution.kind === "one" ? verdict.resolution.via : [];
    const removed = removedLinkId ? graph.links.find((l) => l.id === removedLinkId) : undefined;
    const visible = new Set(showAll ? graph.nodes.map((n) => n.id).concat("__line") : shown);
    if (removed) {
      visible.add(removed.from);
      visible.add(removed.to);
    }

    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (cancelled || !box.current) return;
      cyRef.current?.destroy();
      const node = (id: string, label: string, kind: string) => {
        const bold = kind === "Line" || kind === "Deliverable";
        const l = layoutLabel(label, bold);
        return {
          data: { id, label: l.text, kind, w: kind === "Condition" ? l.w + 24 : l.w, h: l.h },
          classes: path.has(id) ? "path" : "faded",
        };
      };

      const elements: cytoscape.ElementDefinition[] = [
        node("__line", verdict.n === 0 ? "Your line" : `Line ${verdict.n}`, "Line"),
        ...graph.nodes.filter((n) => visible.has(n.id)).map((n) => node(n.id, n.label, n.kind)),
        ...via.map((v) => ({
          data: { id: `MATCH-${v.aliasId}`, source: "__line", target: v.aliasId, label: VERB.MATCHES },
          classes: "path",
        })),
        ...graph.links
          .filter((l) => visible.has(l.from) && visible.has(l.to))
          .map((l) => ({
            data: { id: l.id, source: l.from, target: l.to, label: VERB[l.type] ?? l.type.toLowerCase() },
            classes: [
              path.has(l.from) && path.has(l.to) ? "path" : showAll ? "faded quiet" : "faded",
              l.id === removedLinkId ? "removed" : "",
            ].join(" "),
          })),
      ];

      const placed = placeRows(
        elements
          .filter((e) => e.data.source === undefined)
          .map((e) => ({
            id: e.data.id as string,
            kind: e.data.kind as string,
            w: e.data.w as number,
            h: e.data.h as number,
            onPath: String(e.classes).includes("path"),
          })),
        [...graph.links, ...via.map((v) => ({ from: "__line", to: v.aliasId, type: "MATCHES" }))],
      );
      // Show the graph at full size: the box grows to the graph's height.
      box.current.style.height = `${Math.min(760, Math.max(180, Math.ceil(placed.height) + 28))}px`;
      const cy = cytoscape({
        container: box.current,
        elements,
        // A picture to read, not to rearrange: no zooming, panning or dragging it out of its box.
        userZoomingEnabled: false,
        userPanningEnabled: false,
        autoungrabify: true,
        boxSelectionEnabled: false,
        style: [
          {
            selector: "node",
            style: {
              shape: "round-rectangle",
              width: "data(w)",
              height: "data(h)",
              label: "data(label)",
              "text-wrap": "wrap",
              "text-valign": "center",
              "text-halign": "center",
              "font-family": FONT,
              "font-size": FONT_PX,
              "line-height": LINE_PX / FONT_PX,
              color: INK,
              "background-color": "#FFFFFF",
              "border-width": 1.5,
              "border-color": "#8E9AA6",
            },
          },
          { selector: 'node[kind = "Line"]', style: { "background-color": tone.solid, color: "#FFFFFF", "font-weight": "bold", "border-width": 0 } },
          { selector: 'node[kind = "Deliverable"]', style: { "background-color": INK, color: "#FFFFFF", "font-weight": "bold", "border-width": 0 } },
          { selector: 'node[kind = "Alias"]', style: { "background-color": "#EEF3EA", "border-style": "dashed" } },
          { selector: 'node[kind = "Commitment"]', style: { "background-color": tone.tint, "border-color": tone.solid } },
          { selector: 'node[kind = "PriceApproval"]', style: { "background-color": TONE.CHARGE.tint, "border-color": TONE.CHARGE.solid } },
          // A condition is a cut-corner card: distinct from the rectangles, and its text stays inside it.
          { selector: 'node[kind = "Condition"]', style: { shape: "cut-rectangle", "background-color": TONE.ASK.tint } },
          { selector: 'node[kind = "Party"]', style: { shape: "ellipse" } },
          { selector: "node.faded", style: { opacity: 0.45 } },
          {
            selector: "edge",
            style: {
              width: 1.5,
              "line-color": "#A3ADB7",
              "target-arrow-color": "#A3ADB7",
              "target-arrow-shape": "triangle",
              "curve-style": "bezier",
              label: "data(label)",
              "font-family": FONT,
              "font-size": 12,
              color: "#46535F",
              "text-background-color": "#FBFCFA",
              "text-background-opacity": 1,
              "text-background-padding": "2px",
            },
          },
          { selector: "edge.path", style: { width: 3, "line-color": INK, "target-arrow-color": INK, color: INK } },
          { selector: "edge.faded", style: { opacity: 0.45 } },
          // With every link shown, only the deciding path keeps its words, so labels never pile up.
          { selector: "edge.quiet", style: { label: "" } },
          {
            selector: "edge.removed",
            style: {
              "line-style": "dashed",
              "line-color": "#B3261E",
              "target-arrow-color": "#B3261E",
              color: "#B3261E",
              width: 3,
              opacity: 1,
              label: "removed",
            },
          },
        ],
        maxZoom: 1,
        layout: { name: "preset", positions: placed.pos, padding: 12 },
      });
      cyRef.current = cy;
      cy.fit(undefined, 10);
    });
    return () => {
      cancelled = true;
    };
  }, [graph, verdict, showAll, shown, path, removedLinkId]);

  // When the window narrows or widens, fit the drawing to its box again
  // instead of leaving it cut off at the old width.
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    let width = box.current.clientWidth;
    const watch = new ResizeObserver(() => {
      const now = box.current?.clientWidth ?? width;
      if (now === width) return;
      width = now;
      const cy = cyRef.current;
      if (!cy || cy.destroyed()) return;
      cy.resize();
      cy.fit(undefined, 10);
    });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  useEffect(() => () => cyRef.current?.destroy(), []);

  return (
    <div className="graph-wrap">
      <div
        ref={box}
        className="graph"
        role="img"
        aria-label={`Graph of how line ${verdict.n} connects to its evidence: ${verdict.decisiveLinks.map((l) => l.label).join("; ")}`}
        data-testid="evidence-graph"
      />
      <label className="graph__toggle">
        <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show every link around{" "}
        {item}
      </label>
    </div>
  );
}
