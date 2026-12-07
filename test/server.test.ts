// The HTTP API and the MCP endpoint, served in-process on a free port against
// a temp copy of the committed store.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { copyStoreToTemp, openStore } from "../src/graph/db.ts";
import { COMMITTED_STORE } from "../src/paths.ts";
import { createApp, type StoreHolder } from "../src/server/app.ts";
import { TOOL_NAMES } from "../src/server/mcp.ts";

let server: Server;
let base = "";

beforeAll(async () => {
  const fresh = () => openStore(copyStoreToTemp(COMMITTED_STORE, "server-test"));
  const holder: StoreHolder = {
    current: fresh(),
    reset() {
      holder.current = fresh();
      return holder.current;
    },
  };
  server = createApp(holder).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, body: (await r.json()) as any };
};

async function mcpClient() {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp")));
  return client;
}

function toolJson(r: any) {
  return JSON.parse(r.content[0].text);
}

describe("HTTP API", () => {
  it("health", async () => {
    const r = await get("/api/health");
    expect(r.body.ok).toBe(true);
    expect(r.body.storeSha).toMatch(/^[0-9a-f]{64}$/);
  });

  it("check returns the three verdicts with an evidence graph per line", async () => {
    const r = await get("/api/quotes/Q-DEMO/check");
    expect(r.body.verdicts.map((v: any) => v.recommendation)).toEqual(["NO_CHARGE", "CHARGE", "ASK"]);
    const g = r.body.verdicts[0].graph;
    expect(g.links.map((l: any) => l.id)).toContain("NAMES-new-dashboard");
    expect(g.nodes.map((n: any) => n.id)).toContain("M-0712");
  });

  it("check gives a question the reply chain that followed its evidence", async () => {
    const r = await get("/api/quotes/Q-DEMO/check");
    expect(r.body.verdicts[2].whereItStands.messages.map((m: any) => m.id)).toEqual(["M-0820", "M-0909", "M-1001"]);
    expect(r.body.verdicts[0].whereItStands).toBeNull();
  });

  it("what-if returns before, without and after rollback", async () => {
    const r = await get("/api/quotes/Q-DEMO/what-if?link=NAMES-new-dashboard&line=1");
    expect(r.body.before.verdicts[0].recommendation).toBe("NO_CHARGE");
    expect(r.body.without.verdicts[0].recommendation).toBe("ASK");
    expect(r.body.afterRollback.verdicts[0].recommendation).toBe("NO_CHARGE");
  });

  it("an unknown link is a 400 with a plain message, and the store is unchanged", async () => {
    const before = (await get("/api/health")).body.storeSha;
    const r = await get("/api/quotes/Q-DEMO/what-if?link=NOPE");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain('No link with id "NOPE"');
    expect((await get("/api/health")).body.storeSha).toBe(before);
  });

  it("message detail", async () => {
    const r = await get("/api/messages/M-0712");
    expect(r.body).toMatchObject({ id: "M-0712", speaker: "Sam Ortiz", status: "SENT", at: "2026-07-12T16:40:00Z" });
  });

  it("timeline returns each moment a fact took effect, ending at the quote's answers", async () => {
    const r = await get("/api/quotes/Q-DEMO/timeline");
    expect(r.status).toBe(200);
    expect(r.body.quoteAt).toBe("2026-10-05T10:00:00Z");
    expect(r.body.start.verdicts.map((v: any) => v.recommendation)).toEqual(["ASK", "ASK", "ASK"]);
    const last = r.body.events.at(-1);
    expect(last.at).toBe("2026-10-02T09:15:00Z");
    expect(last.verdicts.map((v: any) => v.recommendation)).toEqual(["NO_CHARGE", "CHARGE", "ASK"]);
    expect(last.facts[0]).toMatchObject({ kind: "approval", source: "M-1002" });
  });

  it("an unknown quote's timeline is a 404 with a plain message", async () => {
    const r = await get("/api/quotes/NOPE/timeline");
    expect(r.status).toBe(404);
    expect(r.body.error).toContain('No quote "NOPE"');
  });

  it("check-line checks a line of your own against the quote's graph, with its evidence graph", async () => {
    const r = await get(
      "/api/quotes/Q-DEMO/check-line?text=" + encodeURIComponent("Spacing fixes on the Design v4 screens") + "&kind=design_tweak",
    );
    expect(r.status).toBe(200);
    expect(r.body.recommendation).toBe("NO_CHARGE");
    expect(r.body.graph.links.map((l: any) => l.id)).toContain("NAMES-design-v4");
  });

  it("check-line refuses a line it cannot check with a plain 400", async () => {
    const r = await get("/api/quotes/Q-DEMO/check-line?text=&kind=design_tweak");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("Write the line's text");
  });

  it("a check as of an earlier moment draws only what had been said by then", async () => {
    const r = await get("/api/quotes/Q-DEMO/check?asOf=2026-06-10T10:02:00Z");
    const ids = r.body.verdicts[1].graph.nodes.map((n: any) => n.id);
    expect(ids).not.toContain("PA-LIST");
    expect(ids).not.toContain("M-1002");
  });

  it("check and what-if accept an as-of moment from the timeline", async () => {
    const check = await get("/api/quotes/Q-DEMO/check?asOf=2026-09-19T23:59:00Z");
    expect(check.body.asOf).toBe("2026-09-19T23:59:00Z");
    expect(check.body.verdicts.map((v: any) => v.recommendation)).toEqual(["ASK", "ASK", "ASK"]);
    const w = await get("/api/quotes/Q-DEMO/what-if?link=ACCEPTED-SA-1&asOf=2026-10-02T09:15:00Z");
    expect(w.body.before.verdicts[1].recommendation).toBe("CHARGE");
    expect(w.body.without.verdicts[1].recommendation).toBe("ASK");
  });
});

describe("local-only safety", () => {
  /** A raw request with a chosen Host header (fetch will not let a caller set Host). */
  function raw(path: string, opts: { method?: string; host?: string; headers?: Record<string, string>; body?: string }) {
    const { port } = server.address() as AddressInfo;
    return new Promise<{ status: number; body: string; type: string }>((done, fail) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: opts.method ?? "GET",
          headers: { host: opts.host ?? `127.0.0.1:${port}`, ...(opts.headers ?? {}) },
        },
        (res) => {
          let body = "";
          res.on("data", (d) => (body += d));
          res.on("end", () => done({ status: res.statusCode ?? 0, body, type: String(res.headers["content-type"]) }));
        },
      );
      req.on("error", fail);
      if (opts.body) req.write(opts.body);
      req.end();
    });
  }

  it("refuses a request addressed to another host name (DNS rebinding)", async () => {
    const r = await raw("/api/health", { host: "attacker.example:8787" });
    expect(r.status).toBe(403);
  });

  it("accepts localhost", async () => {
    const r = await raw("/api/health", { host: "localhost" });
    expect(r.status).toBe(200);
  });

  it("refuses a reset without the page's header, so a cross-site form cannot trigger it", async () => {
    const r = await raw("/api/reset", { method: "POST" });
    expect(r.status).toBe(403);
    expect(JSON.parse(r.body).error).toContain("x-before-send");
  });

  it("a reset with the header leaves the graph unchanged", async () => {
    const before = (await get("/api/health")).body.storeSha;
    const r = await raw("/api/reset", { method: "POST", headers: { "x-before-send": "1" } });
    expect(JSON.parse(r.body)).toMatchObject({ ok: true, storeSha: before });
  });

  it("a malformed JSON body gets a JSON error, not an HTML stack trace", async () => {
    const r = await raw("/api/reset", {
      method: "POST",
      headers: { "content-type": "application/json", "x-before-send": "1" },
      body: "{",
    });
    expect(r.status).toBe(400);
    expect(r.type).toContain("application/json");
    expect(JSON.parse(r.body).error).toBe("The request body is not valid JSON.");
    expect(r.body).not.toMatch(/at .*\.(js|ts):\d+/);
  });
});

describe("MCP endpoint", () => {
  it("serves exactly the documented tools", async () => {
    const c = await mcpClient();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    await c.close();
  });

  it("check_quote gives the three answers with quoted evidence", async () => {
    const c = await mcpClient();
    const out = toolJson(await c.callTool({ name: "check_quote", arguments: { quoteId: "Q-DEMO" } }));
    expect(out.lines.map((l: any) => l.recommendation)).toEqual(["NO_CHARGE", "CHARGE", "ASK"]);
    expect(out.lines[0].evidence[0]).toMatchObject({ quote: "Once it's live, tweaks to the final design are on us", source: "M-0712" });
    expect(out.lines[2].question).toBe("Has the client approved the SMS quote (Q-3)?");
    await c.close();
  });

  it("check_line checks a line of your own, as if added to the quote: line 2 already uses the approval", async () => {
    const client = await mcpClient();
    const r = toolJson(
      await client.callTool({
        name: "check_line",
        arguments: { quoteId: "Q-DEMO", text: "Let staff edit the Google listing hours", changeKind: "new_feature", touchesOutsideSystem: true },
      }),
    );
    expect(r.recommendation).toBe("ASK");
    expect(r.approvalNotFitting).toMatchObject({ source: "M-1002", why: "the approval already covers line 2 of this quote" });
    await client.close();
  });

  it("explain_line tells an agent where line 3's question stands", async () => {
    const client = await mcpClient();
    const r = toolJson(await client.callTool({ name: "explain_line", arguments: { quoteId: "Q-DEMO", line: 3 } }));
    expect(r.whereItStands.summary).toBe("Sam Ortiz wrote last, on 1 Oct 2026; no reply from the client yet.");
    await client.close();
  });

  it("check_line never charges other work on the listing-editing approval", async () => {
    const client = await mcpClient();
    for (const text of ["Permanently delete the Google listing", "Publish edits to the Google listing for USD 2500"]) {
      const r = toolJson(
        await client.callTool({
          name: "check_line",
          arguments: { quoteId: "Q-DEMO", text, changeKind: "new_feature", touchesOutsideSystem: true },
        }),
      );
      expect(r.recommendation, text).toBe("ASK");
      expect(r.approvalNotFitting.source, text).toBe("M-1002");
    }
    await client.close();
  });

  it("what_if_without rolls back", async () => {
    const c = await mcpClient();
    const out = toolJson(
      await c.callTool({ name: "what_if_without", arguments: { quoteId: "Q-DEMO", linkId: "ACCEPTED-SA-1" } }),
    );
    expect(out.lines.map((l: any) => [l.withLink, l.withoutLink, l.afterRollback])).toEqual([
      ["NO_CHARGE", "NO_CHARGE", "NO_CHARGE"],
      ["CHARGE", "ASK", "CHARGE"],
      ["ASK", "ASK", "ASK"],
    ]);
    expect(out.rolledBack).toBe(true);
    await c.close();
  });

  it("search_project finds the July promise and the dashboard's names", async () => {
    const c = await mcpClient();
    const out = toolJson(await c.callTool({ name: "search_project", arguments: { query: "final design tweaks" } }));
    expect(out.messages.map((m: any) => m.id)).toContain("M-0712");
    const out2 = toolJson(await c.callTool({ name: "search_project", arguments: { query: "dashboard" } }));
    expect(out2.names.map((n: any) => n.name)).toEqual(expect.arrayContaining(["new dashboard", "Clinic dashboard"]));
    await c.close();
  });
});
