import { test } from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
process.env.MCP_ACCESS_TOKEN = "t".repeat(40);

const { POST, GET } = await import("../app/api/mcp/[token]/route.ts");
const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
const rpc = (body: unknown) =>
  new Request("http://localhost/api/mcp/x", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });

test("token errado => 404, sem revelar o endpoint", async () => {
  const r = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }), ctx("errado"));
  assert.equal(r.status, 404);
  assert.equal((await GET(new Request("http://localhost/api/mcp/x"), ctx("errado"))).status, 404);
});

test("token certo lista só tools somente-leitura da clínica", async () => {
  const init = await POST(
    rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    ctx(process.env.MCP_ACCESS_TOKEN!),
  );
  assert.equal(init.status, 200);
  const r = await POST(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }), ctx(process.env.MCP_ACCESS_TOKEN!));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const text = await r.text();
  const json = JSON.parse(text.startsWith("event:") || text.includes("\ndata:") ? text.split("data:").pop()!.trim() : text);
  const tools = json.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
  assert.ok(tools.length >= 14, `esperava >= 14 tools, veio ${tools.length}`);
  for (const t of tools) {
    assert.match(t.name, /^clinica_/);
    assert.equal(t.annotations.readOnlyHint, true);
  }
});
