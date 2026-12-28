// Número ligado à Twilio e à Meta ao mesmo tempo — PURO, testado em tests/whatsapp-shared-number-pure.test.ts.
//
// Sem roteamento na Meta, a mesma mensagem chega pelos dois lados com ids diferentes. Com
// roteamento, conversas já abertas seguem só pela Twilio por até 24h. Por isso, com a Meta
// ativa, a cópia da Twilio espera na fila e só é respondida se não veio também pela Meta.

type Copy = { from: string; body?: string; mediaUrl0?: string };

/** Distância máxima entre a chegada das duas cópias da mesma mensagem. */
export const TWIN_WINDOW_MS = 2 * 60 * 1000;
/** Ids de mensagem da Cloud API. Os da Twilio começam com SM ou MM. */
export const META_MESSAGE_ID_PREFIX = "wamid.";

/** Últimos 8 dígitos: o mesmo celular pode vir com ou sem o 9. */
const phoneKey = (from: string) => from.replace(/\D/g, "").slice(-8);

export function isSameInbound(twilio: Copy, meta: Copy): boolean {
  if (phoneKey(twilio.from) !== phoneKey(meta.from)) return false;
  if (twilio.mediaUrl0 || meta.mediaUrl0) return Boolean(twilio.mediaUrl0 && meta.mediaUrl0);
  const a = (twilio.body ?? "").trim();
  const b = (meta.body ?? "").trim();
  // Localização e contato chegam sem texto pela Twilio e como "[Localização]"/"[Contato]" pela Meta.
  return a === b || (a === "" && /^\[(Localização|Contato)\]$/.test(b));
}
