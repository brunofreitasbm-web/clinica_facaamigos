import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Arquivos do agente local (pasta agente-robo do repositório) que ele mesmo baixa para
 * se atualizar (agente 1.5.0+). O .env, a sessão do navegador e a .venv ficam no
 * computador da clínica e nunca passam por aqui. A lista também está em
 * next.config.ts (outputFileTracingIncludes), para os arquivos irem junto no deploy.
 */
export const AGENT_FILES = [
  "agente.py",
  "conecta_portal.py",
  "gerar_token.py",
  "requirements.txt",
  "iniciar.sh",
  "iniciar.bat",
  "instalar_inicio_automatico.sh",
  "env.exemplo",
] as const;

const DIR = path.join(process.cwd(), "agente-robo");
let cachedVersion: string | null | undefined;

/** Versão publicada do agente (VERSAO em agente.py), ou null se os arquivos não vieram no deploy. */
export async function agentLatestVersion(): Promise<string | null> {
  if (cachedVersion !== undefined) return cachedVersion;
  try {
    const src = await readFile(path.join(DIR, "agente.py"), "utf8");
    cachedVersion = /^VERSAO\s*=\s*"([\d.]+)"/m.exec(src)?.[1] ?? null;
  } catch {
    cachedVersion = null;
  }
  return cachedVersion;
}

/** Conteúdo de cada arquivo do agente (texto). Arquivo que faltar no deploy fica de fora. */
export async function readAgentFiles(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of AGENT_FILES) {
    try {
      out[name] = await readFile(path.join(DIR, name), "utf8");
    } catch {
      // ausente: o agente mantém a cópia que já tem
    }
  }
  return out;
}
