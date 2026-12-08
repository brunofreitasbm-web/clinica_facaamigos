import { NextResponse } from "next/server";
import { authenticateAgent } from "@/lib/portal-robot";
import { agentLatestVersion, readAgentFiles } from "@/lib/portal-robot-agent-files";

export const dynamic = "force-dynamic";

/**
 * Atualização automática do agente (1.5.0+): parado sem pedido, se o claim disser que há
 * versão nova, ele baixa os arquivos daqui, grava na própria pasta e se reinicia
 * (iniciar.sh em laço). Só arquivos de código — .env e sessão ficam no computador.
 */
export async function POST(req: Request) {
  const auth = await authenticateAgent(req);
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [version, files] = await Promise.all([agentLatestVersion(), readAgentFiles()]);
  if (!version || !files["agente.py"]) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  return NextResponse.json({ version, files });
}
