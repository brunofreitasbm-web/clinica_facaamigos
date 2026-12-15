import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { errorResult, textResult } from "./format";

/**
 * Registra uma tool SOMENTE LEITURA. Erros viram resultado legível (isError) em vez de
 * derrubar a chamada; o log traz só o nome da tool (nunca os argumentos: podem ter nome de paciente).
 */
export function readTool<S extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  title: string,
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>) => Promise<string>,
): void {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: z.strictObject(shape),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async (args: any) => {
      console.log(JSON.stringify({ mcp_tool: name }));
      try {
        return textResult(await run(args));
      } catch (e) {
        console.error("[mcp]", name, e instanceof Error ? e.message : e);
        return errorResult(`Não consegui consultar agora (${name}). Tente de novo em instantes ou refaça a pergunta com outro filtro.`);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
  );
}

export const patientNameArg = z.string().min(2).max(120).describe("Nome do paciente, completo ou parcial, com ou sem acento. Ex.: 'Ana Souza' ou 'Pedro'.");
