import { McpServer } from "@modelcontextprotocol/server";
import { registerOpsTools } from "./ops-tools";
import { registerPatientTools } from "./patient-tools";

/** Uma instância nova por requisição (modo stateless). Fase 1: somente leitura. */
export function createClinicaMcpServer(): McpServer {
  const server = new McpServer(
    { name: "clinica-facaamigos-mcp", version: "1.0.0" },
    {
      instructions:
        "Consulta (somente leitura) ao sistema da clínica FaçaAmigos. Responda em português do Brasil. Use as tools para obter dados reais; se nenhuma tool cobrir a pergunta, diga que ainda não é possível consultar em vez de inventar. Dados de crianças são sensíveis: responda só o que foi perguntado.",
    },
  );
  registerPatientTools(server);
  registerOpsTools(server);
  return server;
}
