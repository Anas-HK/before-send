// The HTTP API and the MCP endpoint, served in-process on a free port against
// a temp copy of the committed store.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server } from "node:http";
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
    expect(out.lines[0].evidence[0]).toMatchObject({ quote: "tweaks to the final design are on us", source: "M-0712" });
    expect(out.lines[2].question).toBe("Has the client approved Q-3?");
    await c.close();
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
