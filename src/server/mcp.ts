// MCP tools served at /mcp (Streamable HTTP, stateless). They read the same
// graph the page uses. what_if_without deletes nothing permanently: it runs
// inside a transaction that is rolled back.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Store } from "../graph/store.ts";
import { asOfInput, dt, iso } from "../graph/time.ts";
import { buildFtQuery, formatMoney } from "../engine/text.ts";
import { checkCustomLine, checkQuote, whatIfCheck } from "../engine/check.ts";
import { evidenceGraph } from "../engine/evidence-graph.ts";
import { whereItStands } from "../engine/thread.ts";
import type { Ev, Verdict } from "../engine/types.ts";
import { ENGINE_VERSION } from "../paths.ts";

/** A moment: a plain day (the end of that day, UTC) or a UTC timestamp. */
const AS_OF = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/)
  .describe("A day like 2026-09-19 (meaning the end of that day, UTC) or a UTC timestamp like 2026-09-19T16:40:00Z.");

export const TOOL_NAMES = ["search_project", "check_quote", "check_line", "explain_line", "what_if_without"] as const;

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function evidence(e: Ev) {
  return {
    quote: e.quote,
    source: e.source.messageId,
    date: e.at.slice(0, 10),
    speaker: e.source.speaker,
    status: e.source.status,
    authority: e.authority,
    effect: e.effect,
  };
}

function summary(v: Verdict) {
  return {
    line: v.n,
    text: v.text,
    recommendation: v.recommendation,
    status: v.status,
    committed: v.committed.verdict,
    item:
      v.resolution.kind === "one"
        ? { deliverable: v.resolution.deliverableName, matchedName: v.resolution.via[0]!.aliasText }
        : { unresolved: v.resolution.kind, candidates: v.resolution.candidates.map((c) => c.deliverableName) },
    evidence: v.committed.supporting.map(evidence),
    outranked: v.committed.overridden.map(evidence),
    conflicts: v.committed.conflicting.map(evidence),
    priceApproval: v.authorised.approval
      ? { quote: v.authorised.approval.quote, source: v.authorised.approval.messageId, date: v.authorised.approval.at.slice(0, 10) }
      : null,
    // An approval for the same item that does not fit this line: shown for comparison, never used to charge.
    approvalNotFitting: v.authorised.misfit
      ? {
          quote: v.authorised.misfit.approval.quote,
          source: v.authorised.misfit.approval.messageId,
          work: v.authorised.misfit.approval.work,
          why:
            v.authorised.misfit.kind === "used"
              ? `the approval already covers line ${v.authorised.misfit.usedBy} of this quote`
              : v.authorised.misfit.kind === "price"
                ? `the line states ${v.authorised.misfit.stated ? formatMoney(v.authorised.misfit.stated) : "another price"}; the client approved ${v.authorised.misfit.approval.currency} ${v.authorised.misfit.approval.amount}`
                : v.authorised.misfit.kind === "prices"
                  ? `the line states more than one price (${(v.authorised.misfit.prices ?? []).map(formatMoney).join(", ")}); the client approved ${v.authorised.misfit.approval.currency} ${v.authorised.misfit.approval.amount}`
                  : v.authorised.misfit.kind === "recurring"
                    ? `the line charges it "${v.authorised.misfit.terms}"; the client approved ${v.authorised.misfit.approval.currency} ${v.authorised.misfit.approval.amount} with no such terms`
                    : `the approval is for "${v.authorised.misfit.approval.work}", not this line's work`,
        }
      : null,
    question: v.question ?? null,
    decisiveLinks: v.decisiveLinks,
  };
}

export function buildMcpServer(getStore: () => Store): McpServer {
  const server = new McpServer({ name: "before-send", version: ENGINE_VERSION });

  server.registerTool(
    "search_project",
    {
      title: "Search the client history",
      description:
        "Full-text search over every message in the project history (emails, chats, internal notes, drafts) " +
        "and over the names each deliverable has had. Returns message ids, dates, speakers and text.",
      inputSchema: { query: z.string().min(1).max(500), limit: z.number().int().min(1).max(25).optional() },
    },
    ({ query, limit }) => {
      const store = getStore();
      const q = buildFtQuery(query);
      if (q === null) return json({ query, messages: [], names: [] });
      const messages = store
        .run(
          `MATCH (m:Message)-[:BY]->(p:Party)
           SEARCH m IN (FULLTEXT INDEX message_text FOR $q LIMIT $limit) SCORE AS score
           RETURN m.id AS id, m.at AS at, m.status AS status, m.channel AS channel, p.name AS speaker,
                  p.side AS side, m.text AS text, score ORDER BY score DESC`,
          { q, limit: limit ?? 10 },
        )
        .map((r) => ({ ...r, at: iso(r.at) }));
      const names = store.run(
        `MATCH (a:Alias)-[n:NAMES]->(d:Deliverable)
         SEARCH a IN (FULLTEXT INDEX alias_text FOR $q LIMIT 10) SCORE AS score
         RETURN a.text AS name, d.name AS deliverable, n.validFrom AS since ORDER BY score DESC`,
        { q },
      ).map((r) => ({ ...r, since: iso(r.since) }));
      return json({ query, messages, names });
    },
  );

  server.registerTool(
    "check_quote",
    {
      title: "Check a draft quote before sending it",
      description:
        "Checks every line of a draft quote against the client history graph and returns CHARGE, NO_CHARGE or " +
        "ASK per line, with the exact quoted messages behind each answer and the question to ask when evidence " +
        "is missing. Missing evidence is never a reason to charge.",
      inputSchema: {
        quoteId: z.string().min(1),
        line: z.number().int().min(1).optional(),
        asOf: AS_OF.optional(),
      },
    },
    ({ quoteId, line, asOf }) => {
      const c = checkQuote(getStore(), quoteId, { ...(line ? { line } : {}), ...(asOf ? { asOf: asOfInput(asOf) } : {}) });
      return json({ quoteId, asOf: c.asOf, storeSha: c.storeSha, lines: c.verdicts.map(summary) });
    },
  );

  server.registerTool(
    "check_line",
    {
      title: "Check a line before adding it to a quote",
      description:
        "Checks one line you are thinking of adding to a draft quote, against the same client history graph and " +
        "rules as the quote's own lines, as of the quote's date. Returns CHARGE, NO_CHARGE or ASK with the quoted " +
        "evidence, or the question to ask. Nothing is written to the graph.",
      inputSchema: {
        quoteId: z.string().min(1),
        text: z.string().min(1).max(200),
        changeKind: z.enum(["design_tweak", "new_feature", "backend", "revision"]),
        hours: z.number().min(0).max(1000).optional(),
        touchesOutsideSystem: z
          .boolean()
          .optional()
          .describe("True when the work writes to a system outside the product, such as the client's Google listing."),
        asOf: AS_OF.optional(),
      },
    },
    ({ quoteId, text, changeKind, hours, touchesOutsideSystem, asOf }) => {
      const v = checkCustomLine(
        getStore(),
        quoteId,
        { text, changeKind, ...(hours !== undefined ? { hours } : {}), touches: touchesOutsideSystem ? ["write_external"] : [] },
        asOf ? asOfInput(asOf) : undefined,
      );
      return json(summary(v));
    },
  );

  server.registerTool(
    "explain_line",
    {
      title: "Explain one quote line in full",
      description:
        "Returns the full decision for one quote line: how the line was matched to a deliverable, every piece of " +
        "evidence with its authority, the rules that fired, the evidence graph (nodes and links) around it, and, " +
        "when the answer is a question, where the conversation stands (the replies after the deciding message).",
      inputSchema: { quoteId: z.string().min(1), line: z.number().int().min(1) },
    },
    ({ quoteId, line }) => {
      const store = getStore();
      const c = checkQuote(store, quoteId, { line });
      const v = c.verdicts[0]!;
      const graph = v.resolution.kind === "one" ? evidenceGraph(store, v.resolution.deliverableId, c.asOf) : null;
      return json({
        ...summary(v),
        rulesFired: v.rulesFired,
        resolution: v.resolution,
        graph,
        whereItStands: whereItStands(store, v, c.asOf),
      });
    },
  );

  server.registerTool(
    "what_if_without",
    {
      title: "What if one link in the graph were removed?",
      description:
        "Re-checks the quote with one link removed (for example a name link, the client's acceptance of the " +
        "agreement, or a price approval), explains how each answer changes, then rolls the change back. " +
        "Link ids come from decisiveLinks in check_quote.",
      inputSchema: { quoteId: z.string().min(1), linkId: z.string().min(1), line: z.number().int().min(1).optional() },
    },
    ({ quoteId, linkId, line }) => {
      const w = whatIfCheck(getStore(), quoteId, linkId, line ? { line } : {});
      return json({
        link: w.link,
        lines: w.before.verdicts.map((b, i) => ({
          line: b.n,
          text: b.text,
          withLink: b.recommendation,
          withoutLink: w.without.verdicts[i]!.recommendation,
          questionWithoutLink: w.without.verdicts[i]!.question ?? null,
          afterRollback: w.afterRollback.verdicts[i]!.recommendation,
          why: w.explanations[i],
        })),
        rolledBack: w.before.storeSha === w.afterRollback.storeSha,
      });
    },
  );

  return server;
}

// Exported for tests that assert dates parse the same way the tools do.
export const _internal = { dt };
