import { createMcpHandler } from "@modelcontextprotocol/server";
import { isValidMcpToken } from "@/lib/mcp/auth";
import { createClinicaMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Segredo no link (o Gemini conecta sem login). Token errado/ausente => 404, sem revelar que o endpoint existe.
// Uma instância de McpServer por requisição (stateless).
const handler = createMcpHandler(() => createClinicaMcpServer(), { onerror: (e) => console.error("[mcp]", e.message) });

async function serve(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!isValidMcpToken(token, process.env.MCP_ACCESS_TOKEN)) return new Response("Not found", { status: 404 });
  const response = await handler.fetch(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export { serve as GET, serve as POST, serve as DELETE };
