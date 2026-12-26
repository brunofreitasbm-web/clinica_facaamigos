// Histórico da conversa no formato que a IA precisa devolver. PURO.
//
// O agente de FAQ pede a resposta em JSON, mas o histórico ia com as falas da
// clínica em texto corrido. O modelo imitava o histórico e respondia em texto:
// o DeepSeek (modo JSON) voltava vazio e o Gemini mandava a resposta certa sem
// JSON, que era descartada como "IA fora do ar" (dez/2026).

const MODEL_INTENTS = new Set([
  "planos", "valores", "local", "horarios", "terapias", "agendamento",
  "lista_espera", "relatorio", "venda_particular", "emprego", "outro",
]);
const ESCALATED_PREFIX = "escalado_";

/** Fala anterior da clínica no mesmo JSON pedido no prompt do agente de FAQ (lib/twilio-faq-bot.ts). */
export function faqHistoryReply(body: string, storedIntent: string | null | undefined): string {
  const escalated = storedIntent?.startsWith(ESCALATED_PREFIX) ?? false;
  const motivo = escalated ? storedIntent!.slice(ESCALATED_PREFIX.length) : null;
  const intent = storedIntent?.replace(/^(faq|escalado)_/, "") ?? "";
  return JSON.stringify({
    resposta: body,
    escalar: escalated,
    motivo,
    intent: MODEL_INTENTS.has(intent) ? intent : "outro",
    convenio: null,
    relatorio_dados: null,
    concluido: false,
  });
}

/**
 * A IA respondeu em texto corrido em vez de JSON? Devolve o texto para enviar.
 * JSON quebrado (começa com chave, colchete, aspas ou cerca de código) devolve null:
 * isso nunca pode chegar à família.
 */
export function plainTextReply(raw: string): string | null {
  const text = raw.trim();
  if (!/\p{L}{2}/u.test(text) || /^[{["`]/.test(text) || /"(resposta|escalar|motivo|intent)"\s*:/.test(text)) return null;
  return text;
}
