import { timingSafeEqual } from "node:crypto";
import { signBridgeBody } from "@/lib/playground/bridge-auth";

// Integração com a plataforma de jogos. Mesmo HMAC-SHA256 da ponte do Playground
// (reaproveita signBridgeBody), mas com os cabeçalhos do contrato da plataforma
// (x-fa-timestamp em MILISSEGUNDOS, x-fa-signature) e segredo próprio.
// A ponte do Playground (x-fa-bridge-*, em segundos) NÃO foi alterada.
export const JOGOS_TIMESTAMP_HEADER = "x-fa-timestamp";
export const JOGOS_SIGNATURE_HEADER = "x-fa-signature";
export const JOGOS_WINDOW_MS = 300_000;

type Verdict = { ok: true } | { ok: false; reason: "missing" | "expired" | "invalid" };

export function verifyJogosSignature(args: {
  secret: string | undefined;
  timestampHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowMs: number;
}): Verdict {
  const { secret, timestampHeader, signatureHeader, rawBody, nowMs } = args;
  if (!secret || !timestampHeader || !signatureHeader) return { ok: false, reason: "missing" };
  if (!/^\d{1,16}$/.test(timestampHeader)) return { ok: false, reason: "invalid" };
  const ts = Number(timestampHeader);
  if (Math.abs(nowMs - ts) > JOGOS_WINDOW_MS) return { ok: false, reason: "expired" };
  if (!/^[0-9a-f]{64}$/i.test(signatureHeader)) return { ok: false, reason: "invalid" };

  const expected = Buffer.from(signBridgeBody(secret, ts, rawBody), "hex");
  const given = Buffer.from(signatureHeader, "hex");
  if (given.length !== expected.length) return { ok: false, reason: "invalid" };
  return timingSafeEqual(given, expected) ? { ok: true } : { ok: false, reason: "invalid" };
}

/** Limite simples em memória (por instância), uma janela de 1 minuto por balde. Melhor esforço. */
const buckets = new Map<string, { start: number; count: number }>();
export function allowAttempt(bucket: string, limit: number, nowMs: number): boolean {
  const cur = buckets.get(bucket);
  if (!cur || nowMs - cur.start >= 60_000) {
    buckets.set(bucket, { start: nowMs, count: 1 });
    return true;
  }
  cur.count += 1;
  return cur.count <= limit;
}
export function resetAttemptsForTests(): void {
  buckets.clear();
}
