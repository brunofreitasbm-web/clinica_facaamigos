import { McpServer } from "@modelcontextprotocol/server";
import { registerOpsTools } from "./ops-tools";
import { registerPatientTools } from "./patient-tools";
import { registerSendTools } from "./send-tools";
import { registerWriteTools } from "./write-tools";

/**
 * Uma instância nova por requisição (modo stateless). Leitura sempre; edições só com o token de escrita;
 * envio de WhatsApp só com o token de envio (`send` já inclui as edições).
 */
export function createClinicaMcpServer(opts: { write?: boolean; send?: boolean } = {}): McpServer {
  const server = new McpServer(
    { name: "clinica-facaamigos-mcp", version: "1.0.0" },
    {
      instructions:
        "Consulta ao sistema da clínica FaçaAmigos. Responda em português do Brasil. Use as tools para obter dados reais; se nenhuma tool cobrir a pergunta, diga que ainda não é possível consultar em vez de inventar. Edições (tools que gravam) exigem mostrar a prévia ao usuário e só confirmar após o 'sim' dele. Envios de WhatsApp só acontecem com o código de confirmação que a prévia devolve. Dados de crianças são sensíveis: responda só o que foi perguntado.",
    },
  );
  registerPatientTools(server);
  registerOpsTools(server);
  if (opts.write || opts.send) registerWriteTools(server);
  if (opts.send) registerSendTools(server);
  return server;
}
