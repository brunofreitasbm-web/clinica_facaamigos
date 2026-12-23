// Código de confirmação do MCP de envio: a prévia devolve um código curto ligado à ferramenta e aos
// argumentos; o envio só acontece se o mesmo código voltar. Assim o "sim" do usuário deixa de depender
// da boa-fé do agente: o servidor confere. Sem estado nem banco (serverless): é um HMAC por janela de tempo.
import { createHmac, timingSafeEqual } from "node:crypto";

/** Janela de 5 min. A verificação aceita o balde atual e o anterior, então o código vale de 5 a 10 min. */
export const CONFIRM_CODE_BUCKET_MS = 5 * 60 * 1000;

const MIN_SECRET_LENGTH = 32;
const CODE_RE = /^[0-9a-f]{8}$/;

/** JSON canônico: chaves ordenadas recursivamente e sem undefined, para a ordem das chaves não mudar o código. */
function canonical(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const parts = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`);
  return `{${parts.join(",")}}`;
}

function codeForBucket(secret: string, tool: string, payload: unknown, bucket: number): string {
  return createHmac("sha256", secret).update(`${tool}\n${canonical(payload)}\n${bucket}`).digest("hex").slice(0, 8);
}

/** Emite o código (8 hex minúsculos) para esta ferramenta e estes argumentos, no instante `nowMs`. */
export function issueConfirmCode(secret: string, tool: string, payload: unknown, nowMs: number = Date.now()): string {
  if (!secret || secret.length < MIN_SECRET_LENGTH) throw new Error("Segredo do MCP de envio ausente ou curto");
  return codeForBucket(secret, tool, payload, Math.floor(nowMs / CONFIRM_CODE_BUCKET_MS));
}

/** true só se o código bate com a ferramenta e os argumentos e não expirou. Falha fechada em qualquer dúvida. */
export function verifyConfirmCode(secret: string, code: string, tool: string, payload: unknown, nowMs: number = Date.now()): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return false;
  if (typeof code !== "string") return false;
  const received = code.trim().toLowerCase();
  if (!CODE_RE.test(received)) return false;
  const bucket = Math.floor(nowMs / CONFIRM_CODE_BUCKET_MS);
  const got = Buffer.from(received, "utf8");
  let ok = false;
  for (const b of [bucket, bucket - 1]) {
    const want = Buffer.from(codeForBucket(secret, tool, payload, b), "utf8");
    if (timingSafeEqual(got, want)) ok = true; // sem curto-circuito: tempo constante entre os dois baldes
  }
  return ok;
}
