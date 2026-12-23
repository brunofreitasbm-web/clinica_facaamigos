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

type ListedTool = { name: string; annotations: { readOnlyHint: boolean }; inputSchema: { properties: Record<string, unknown> } };
const listTools = async (token: string): Promise<ListedTool[]> => {
  const r = await POST(rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }), ctx(token));
  assert.equal(r.status, 200);
  const text = await r.text();
  const json = JSON.parse(text.includes("\ndata:") || text.startsWith("event:") ? text.split("data:").pop()!.trim() : text);
  return json.result.tools as ListedTool[];
};
const SEND_TOOL = "clinica_cobrar_documento_whatsapp";
const EDIT_TOOLS = ["clinica_atualizar_interessado", "clinica_confirmar_presenca", "clinica_registrar_interessado"];

test("token de escrita expõe as tools de edição (com confirmação); token de leitura não", async () => {
  process.env.MCP_WRITE_TOKEN = "w".repeat(40);
  const names = listTools;
  const read = await names(process.env.MCP_ACCESS_TOKEN!);
  assert.ok(read.every((t) => t.annotations.readOnlyHint), "token de leitura só pode ter tools somente-leitura");
  const write = await names(process.env.MCP_WRITE_TOKEN!);
  const edits = write.filter((t) => !t.annotations.readOnlyHint);
  assert.deepEqual(edits.map((t) => t.name).sort(), EDIT_TOOLS);
  for (const t of edits) assert.ok("confirmar" in t.inputSchema.properties, `${t.name} deve exigir confirmar`);
  assert.ok(!write.some((t) => t.name === SEND_TOOL), "o token de escrita não pode enxergar o envio de WhatsApp");
  assert.equal((await POST(rpc({ jsonrpc: "2.0", id: 4, method: "tools/list" }), ctx("errado"))).status, 404);
});

test("token de envio expõe as edições e o envio de WhatsApp (com código de confirmação); os outros níveis não", async () => {
  process.env.MCP_WRITE_TOKEN = "w".repeat(40);
  process.env.MCP_SEND_TOKEN = "s".repeat(40);
  const send = await listTools(process.env.MCP_SEND_TOKEN);
  const edits = send.filter((t) => !t.annotations.readOnlyHint);
  assert.deepEqual(edits.map((t) => t.name).sort(), [...EDIT_TOOLS, SEND_TOOL].sort());
  const cobrar = edits.find((t) => t.name === SEND_TOOL)!;
  assert.equal(cobrar.annotations.readOnlyHint, false);
  assert.ok("codigo_confirmacao" in cobrar.inputSchema.properties, "o envio deve exigir codigo_confirmacao");
  assert.ok(!("confirmar" in cobrar.inputSchema.properties), "o envio não pode aceitar um simples confirmar=true");
  for (const t of edits.filter((x) => x.name !== SEND_TOOL)) assert.ok("confirmar" in t.inputSchema.properties, `${t.name} deve exigir confirmar`);
  assert.ok(send.filter((t) => t.annotations.readOnlyHint).length >= 14, "o token de envio também consulta");
  for (const level of [process.env.MCP_ACCESS_TOKEN!, process.env.MCP_WRITE_TOKEN]) {
    assert.ok(!(await listTools(level)).some((t) => t.name === SEND_TOOL), "só o token de envio enxerga o envio de WhatsApp");
  }
  assert.equal((await POST(rpc({ jsonrpc: "2.0", id: 5, method: "tools/list" }), ctx("errado"))).status, 404);
});

test("dois tokens com o mesmo valor: vale o nível mais alto (envio)", async () => {
  const antes = process.env.MCP_WRITE_TOKEN;
  process.env.MCP_SEND_TOKEN = "x".repeat(40);
  process.env.MCP_WRITE_TOKEN = "x".repeat(40);
  try {
    assert.ok((await listTools("x".repeat(40))).some((t) => t.name === SEND_TOOL));
  } finally {
    process.env.MCP_WRITE_TOKEN = antes;
    process.env.MCP_SEND_TOKEN = "s".repeat(40);
  }
});

test("sem MCP_SEND_TOKEN configurado, ninguém chega ao envio (nem com token vazio)", async () => {
  const antes = process.env.MCP_SEND_TOKEN;
  delete process.env.MCP_SEND_TOKEN;
  try {
    assert.equal((await POST(rpc({ jsonrpc: "2.0", id: 6, method: "tools/list" }), ctx(""))).status, 404);
    assert.ok(!(await listTools(process.env.MCP_WRITE_TOKEN!)).some((t) => t.name === SEND_TOOL));
  } finally {
    process.env.MCP_SEND_TOKEN = antes;
  }
});
