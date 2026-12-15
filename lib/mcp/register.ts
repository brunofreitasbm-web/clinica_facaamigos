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

/**
 * Registra uma tool de ESCRITA (só no servidor do token de escrita). Exige `confirmar: true`:
 * sem isso devolve uma prévia e orienta o assistente a pedir o "sim" do usuário.
 * `plan` valida e descreve a ação; `apply` grava e devolve a resposta.
 */
export function writeTool<S extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  title: string,
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>) => Promise<{ preview: string } | { error: string }>,
  apply: (args: z.infer<z.ZodObject<S>>) => Promise<string>,
): void {
  const fullShape = {
    ...shape,
    confirmar: z.boolean().default(false).describe("Só envie true DEPOIS de o usuário confirmar a prévia mostrada. Sem true, nada é gravado."),
  };
  server.registerTool(
    name,
    {
      title,
      description: `${description}\nEDIÇÃO: primeiro chame sem 'confirmar' para ver a prévia, mostre ao usuário e só então chame de novo com confirmar=true.`,
      inputSchema: z.strictObject(fullShape),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (async (args: any) => {
      console.log(JSON.stringify({ mcp_tool: name, write: true, confirmed: Boolean(args.confirmar) }));
      try {
        const plan = await run(args);
        if ("error" in plan) return errorResult(plan.error);
        if (!args.confirmar) return textResult(`PRÉVIA (nada foi gravado ainda):\n${plan.preview}\n\nPeça a confirmação do usuário e chame de novo com confirmar=true.`);
        return textResult(await apply(args));
      } catch (e) {
        console.error("[mcp]", name, e instanceof Error ? e.message : e);
        return errorResult(`Não consegui gravar agora (${name}). Nada foi alterado; tente de novo em instantes.`);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
  );
}

export const patientNameArg = z.string().min(2).max(120).describe("Nome do paciente, completo ou parcial, com ou sem acento. Ex.: 'Ana Souza' ou 'Pedro'.");
