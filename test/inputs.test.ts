// What people type: dates in either form, unknown routes, bad input. Every
// surface answers with a plain sentence, never a stack trace or an HTML page.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { copyStoreToTemp, openStore } from "../src/graph/db.ts";
import { COMMITTED_STORE } from "../src/paths.ts";
import { createApp, type StoreHolder } from "../src/server/app.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
let server: Server;
let base = "";

beforeAll(async () => {
  const fresh = () => openStore(copyStoreToTemp(COMMITTED_STORE, "inputs-test"));
  const holder: StoreHolder = { current: fresh(), reset: () => (holder.current = fresh()) };
  server = createApp(holder).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, type: r.headers.get("content-type") ?? "", body: (await r.json().catch(() => null)) as any };
};

describe("dates and bad input", () => {
  it("the API takes a plain day as the end of that day", async () => {
    const r = await get("/api/quotes/Q-DEMO/check?asOf=2026-09-19");
    expect(r.status).toBe(200);
    expect(r.body.asOf).toBe("2026-09-19T23:59:59Z");
  });

  it("a date the API cannot read is a 400 with the two accepted forms", async () => {
    const r = await get("/api/quotes/Q-DEMO/check?asOf=yesterday");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("like 2026-09-01 or 2026-09-01T16:40:00Z");
  });

  it("an unknown quote is still a 404", async () => {
    expect((await get("/api/quotes/NOPE/check")).status).toBe(404);
  });

  it("an unknown API route is a JSON 404, not an HTML page", async () => {
    const r = await get("/api/nothing-here");
    expect(r.status).toBe(404);
    expect(r.type).toContain("application/json");
    expect(r.body.error).toContain("/api/nothing-here");
  });

  it("MCP takes a plain day too", async () => {
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp")));
    const r = (await client.callTool({ name: "check_quote", arguments: { quoteId: "Q-DEMO", asOf: "2026-09-19" } })) as any;
    const out = JSON.parse(r.content[0].text);
    expect(out.asOf).toBe("2026-09-19T23:59:59Z");
    expect(out.lines.map((l: any) => l.recommendation)).toEqual(["ASK", "ASK", "ASK"]);
    await client.close();
  });

  it("the terminal checker says what is wrong with a date, without a stack trace", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/check.ts", "Q-DEMO", "--as-of", "yesterday"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("like 2026-09-01 or 2026-09-01T16:40:00Z");
    expect(r.stderr).not.toMatch(/\n\s+at /);
  });
});
