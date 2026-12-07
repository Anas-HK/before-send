// The HTTP app: JSON API for the page, MCP at /mcp, and the built page.
import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Store } from "../graph/db.ts";
import { iso } from "../graph/time.ts";
import { checkQuote, whatIfCheck } from "../engine/check.ts";
import { evidenceGraph } from "../engine/evidence-graph.ts";
import { ENGINE_VERSION, ROOT } from "../paths.ts";
import { buildMcpServer } from "./mcp.ts";

export interface StoreHolder {
  current: Store;
  /** Swap in a fresh copy of the committed store (used by Reset). */
  reset(): Store;
}

function fail(res: Response, e: unknown, status = 400) {
  res.status(status).json({ error: e instanceof Error ? e.message : String(e) });
}

function asOfParam(req: Request): { asOf?: string } {
  const v = req.query.asOf;
  return typeof v === "string" && v ? { asOf: v } : {};
}

export function createApp(holder: StoreHolder) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    const c = checkQuote(holder.current, "Q-DEMO");
    res.json({ ok: true, engineVersion: ENGINE_VERSION, storeSha: c.storeSha });
  });

  app.get("/api/quotes", (_req, res) => {
    const rows = holder.current.run(
      `MATCH (q:Quote)-[:HAS_LINE]->(l:QuoteLine)
       RETURN q.id AS id, q.title AS title, q.at AS at, count(l) AS lines ORDER BY at`,
    );
    res.json(rows.map((r) => ({ ...r, at: iso(r.at), lines: Number(r.lines) })));
  });

  app.get("/api/quotes/:id/check", (req, res) => {
    try {
      const c = checkQuote(holder.current, req.params.id, asOfParam(req));
      res.json({
        ...c,
        verdicts: c.verdicts.map((v) => ({
          ...v,
          graph: v.resolution.kind === "one" ? evidenceGraph(holder.current, v.resolution.deliverableId) : null,
        })),
      });
    } catch (e) {
      fail(res, e, 404);
    }
  });

  app.get("/api/quotes/:id/what-if", (req, res) => {
    try {
      const link = String(req.query.link ?? "");
      if (!link) throw new Error("Pass ?link=<link id>");
      const line = req.query.line ? Number(req.query.line) : undefined;
      res.json(whatIfCheck(holder.current, req.params.id, link, { ...asOfParam(req), ...(line ? { line } : {}) }));
    } catch (e) {
      fail(res, e);
    }
  });

  app.get("/api/messages/:id", (req, res) => {
    const rows = holder.current.run(
      `MATCH (m:Message {id: $id})-[:BY]->(p:Party)
       RETURN m.id AS id, m.at AS at, m.channel AS channel, m.status AS status, m.threadId AS threadId,
              m.text AS text, p.name AS speaker, p.side AS side, p.org AS org`,
      { id: req.params.id },
    );
    if (!rows[0]) return fail(res, new Error(`No message ${req.params.id}`), 404);
    res.json({ ...rows[0], at: iso(rows[0].at) });
  });

  app.post("/api/reset", (_req, res) => {
    const s = holder.reset();
    res.json({ ok: true, storeSha: checkQuote(s, "Q-DEMO").storeSha });
  });

  // MCP, stateless: a fresh server and transport per request.
  const mcp = async (req: Request, res: Response) => {
    const server = buildMcpServer(() => holder.current);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) fail(res, e, 500);
    }
  };
  app.post("/mcp", mcp);
  app.get("/mcp", (_req, res) => res.status(405).json({ error: "Use POST for MCP requests." }));

  const web = resolve(ROOT, "web", "dist");
  if (existsSync(web)) {
    app.use(express.static(web));
  } else {
    app.get("/", (_req, res) =>
      res.type("text").send("before-send is running. Try GET /api/quotes/Q-DEMO/check or npm run check."),
    );
  }

  return app;
}
