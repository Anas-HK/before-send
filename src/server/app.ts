// The HTTP app: JSON API for the page, MCP at /mcp, and the built page.
import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Store } from "../graph/store.ts";
import { asOfInput, iso } from "../graph/time.ts";
import { checkCustomLine, checkQuote, loadQuote, whatIfCheck } from "../engine/check.ts";
import { present } from "../engine/present.ts";
import { quoteTimeline } from "../engine/timeline.ts";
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

/** ?asOf= as a plain day (the end of that day) or a UTC timestamp; throws a readable error otherwise. */
function asOfParam(req: Request): { asOf?: string } {
  const v = req.query.asOf;
  return typeof v === "string" && v ? { asOf: asOfInput(v) } : {};
}

/** Header the page sends on POST requests; a cross-site page cannot send it without a preflight. */
export const WRITE_HEADER = "x-before-send";

export function createApp(holder: StoreHolder, opts: { extraHosts?: string[] } = {}) {
  const app = express();
  app.disable("x-powered-by");

  // Only answer requests addressed to this machine by name. A web page on
  // another site that rebinds its own host name to 127.0.0.1 is refused.
  const allowed = new Set(["127.0.0.1", "localhost", "[::1]", ...(opts.extraHosts ?? [])]);
  app.use((req, res, next) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
    if (!allowed.has(host)) {
      res.status(403).json({ error: `Requests must be addressed to 127.0.0.1 or localhost, not "${host}".` });
      return;
    }
    next();
  });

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
    let opts: { asOf?: string };
    try {
      opts = asOfParam(req);
    } catch (e) {
      return fail(res, e, 400);
    }
    try {
      const c = checkQuote(holder.current, req.params.id, opts);
      res.json({ ...c, verdicts: c.verdicts.map((v) => present(holder.current, v, c.asOf)) });
    } catch (e) {
      fail(res, e, 404);
    }
  });

  // A line of your own, checked against the same graph as the quote's lines.
  // Read-only: nothing is written, so a GET is enough.
  app.get("/api/quotes/:id/check-line", (req, res) => {
    try {
      const touches = typeof req.query.touches === "string" && req.query.touches ? req.query.touches.split(",") : [];
      const asOf = asOfParam(req).asOf ?? loadQuote(holder.current, req.params.id).at;
      const v = checkCustomLine(
        holder.current,
        req.params.id,
        {
          text: String(req.query.text ?? ""),
          changeKind: String(req.query.kind ?? ""),
          ...(req.query.hours ? { hours: Number(req.query.hours) } : {}),
          touches,
        },
        asOf,
      );
      res.json(present(holder.current, v, asOf));
    } catch (e) {
      fail(res, e);
    }
  });

  app.get("/api/quotes/:id/timeline", (req, res) => {
    try {
      res.json(quoteTimeline(holder.current, req.params.id));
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

  app.post("/api/reset", (req, res) => {
    if (req.get(WRITE_HEADER) !== "1") {
      fail(res, new Error(`Send the header "${WRITE_HEADER}: 1" to reset.`), 403);
      return;
    }
    const s = holder.reset();
    res.json({ ok: true, storeSha: checkQuote(s, "Q-DEMO").storeSha });
  });

  // Any other /api path: a JSON 404, never Express's HTML page.
  app.use("/api", (req, res) => {
    res.status(404).json({ error: `No such API route: ${req.method} ${req.originalUrl}` });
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

  // Every error, including a malformed JSON body, is answered as JSON with a
  // plain message: never Express's HTML page with a stack trace.
  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = typeof (err as { status?: unknown }).status === "number" ? (err as { status: number }).status : 500;
    const message =
      status === 400 && (err as { type?: string }).type === "entity.parse.failed"
        ? "The request body is not valid JSON."
        : err instanceof Error
          ? err.message
          : String(err);
    if (!res.headersSent) res.status(status).json({ error: message });
  });

  return app;
}
