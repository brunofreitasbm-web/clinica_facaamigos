// Autenticação do MCP: segredo no link (o Gemini conecta sem login). Falha fechada.
import { createHash, timingSafeEqual } from "node:crypto";

const MIN_TOKEN_LENGTH = 32;

/** true só se há token configurado (≥32 caracteres) e o recebido é idêntico; compara em tempo constante. */
export function isValidMcpToken(received: string | null | undefined, expected: string | null | undefined): boolean {
  if (!received || !expected || expected.length < MIN_TOKEN_LENGTH) return false;
  const a = createHash("sha256").update(received).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
