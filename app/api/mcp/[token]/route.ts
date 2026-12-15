import { createMcpHandler } from "@modelcontextprotocol/server";
import { isValidMcpToken } from "@/lib/mcp/auth";
import { createClinicaMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Segredo no link (o Gemini conecta sem login). Token errado/ausente => 404, sem revelar que o endpoint existe.
// Três níveis, cada um com o seu valor (a rota confere do mais alto para o mais baixo; se dois tokens tiverem o MESMO valor, vale o nível mais alto):
//   MCP_SEND_TOKEN   = consulta + edições + envio de WhatsApp (com código de confirmação);
//   MCP_WRITE_TOKEN  = consulta + edições com confirmação;
//   MCP_ACCESS_TOKEN = só consulta.
// Uma instância de McpServer por requisição (stateless).
const onerror = (e: Error) => console.error("[mcp]", e.message);
const readHandler = createMcpHandler(() => createClinicaMcpServer(), { onerror });
const writeHandler = createMcpHandler(() => createClinicaMcpServer({ write: true }), { onerror });
const sendHandler = createMcpHandler(() => createClinicaMcpServer({ send: true }), { onerror });

async function serve(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const handler = isValidMcpToken(token, process.env.MCP_SEND_TOKEN)
    ? sendHandler
    : isValidMcpToken(token, process.env.MCP_WRITE_TOKEN)
      ? writeHandler
      : isValidMcpToken(token, process.env.MCP_ACCESS_TOKEN)
        ? readHandler
        : null;
  if (!handler) return new Response("Not found", { status: 404 });
  const response = await handler.fetch(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export { serve as GET, serve as POST, serve as DELETE };
