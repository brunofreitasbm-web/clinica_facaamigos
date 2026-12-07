import { NextResponse } from "next/server";
import { allowAttempt, verifyJogosSignature, JOGOS_SIGNATURE_HEADER, JOGOS_TIMESTAMP_HEADER } from "./auth";

/** Segredo = JOGOS_BRIDGE_SECRET (na plataforma: CLINICA_V1_SEGREDO). */
export type SignedJson = { ok: true; body: unknown } | { ok: false; response: NextResponse };

/**
 * Autentica (HMAC sobre o corpo bruto), aplica o limite de tentativas e lê o JSON.
 * Ordem: 401 (assinatura) -> 429 (limite) -> 400 (corpo). O corpo nunca é logado.
 */
export async function readJogosRequest(req: Request, bucket: string, limitPerMinute: number): Promise<SignedJson> {
  const rawBody = await req.text();
  const nowMs = Date.now();
  const verdict = verifyJogosSignature({
    secret: process.env.JOGOS_BRIDGE_SECRET,
    timestampHeader: req.headers.get(JOGOS_TIMESTAMP_HEADER),
    signatureHeader: req.headers.get(JOGOS_SIGNATURE_HEADER),
    rawBody,
    nowMs,
  });
  if (!verdict.ok) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Não autorizado." }, { status: 401 }) };
  }
  if (!allowAttempt(bucket, limitPerMinute, nowMs)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Muitas tentativas. Aguarde um minuto." },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    };
  }
  try {
    return { ok: true, body: JSON.parse(rawBody) };
  } catch {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Corpo inválido." }, { status: 400 }) };
  }
}
