import { GREETING_REPEAT_WINDOW_MS } from "@/lib/greeting-pure";

// Etapas de chatbot_sessions em que outro bot já está esperando um anexo
// (PDF/foto) do telefone — se estiver numa delas, a ingestão de mídia "a frio"
// não deve interceptar a mensagem, senão o anexo nunca chega ao fluxo que o
// pediu. Os steps `intake_*` (lib/twilio-intake-bot.ts) já são tratados antes,
// mas também entram aqui como rede de segurança.
export const ANAMNESIS_AWAITING_ATTACHMENT_STEPS = new Set([
  // Fluxo enxuto (lib/twilio-anamnesis-bot.ts): todos os documentos numa etapa só.
  "awaiting_documents",
  "awaiting_laudo",
  "awaiting_carteirinha",
  // Faltava aqui: a foto do RG caía na ingestão "a frio" ("Recebido! 📄") e o
  // fluxo nunca avançava — 16 leads travados nesta etapa (auditoria out/2026).
  "awaiting_documento_identidade",
  // Etapas do fluxo antigo, para sessões que pararam no meio.
  "awaiting_has_laudo",
  "awaiting_has_guia",
  "awaiting_laudo_pdf",
  "awaiting_guia_pdf",
  "awaiting_carteirinha_frente",
  "awaiting_carteirinha_verso",
  // Espera texto, mas se a pessoa mandar foto da carteirinha aqui o bot deve
  // responder pedindo pra digitar, em vez de a ingestão de rascunhos engolir.
  "awaiting_card_number",
]);

async function adminClient() {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  return createAdminClient();
}

async function readSessionRow(phone: string): Promise<{ current_step?: string } | null> {
  const { data } = await (await adminClient())
    .from("chatbot_sessions")
    .select("current_step")
    .eq("phone_number", phone)
    .maybeSingle();
  return data;
}

export async function readSessionStep(phone: string): Promise<string> {
  try {
    return (await readSessionRow(phone))?.current_step ?? "";
  } catch {
    return "";
  }
}

export async function checkAwaitingAttachmentDirectly(phone: string): Promise<boolean> {
  try {
    const data = await readSessionRow(phone);
    const step = data?.current_step ?? "";
    return Boolean(data && (ANAMNESIS_AWAITING_ATTACHMENT_STEPS.has(step) || step.startsWith("intake_")));
  } catch {
    return false;
  }
}

/**
 * A clínica (bot ou atendente) já respondeu nesta conversa dentro da janela de
 * `GREETING_REPEAT_WINDOW_MS`? Usado para não repetir as boas-vindas.
 */
export async function hasRecentOutbound(conversationId: string): Promise<boolean> {
  const since = new Date(Date.now() - GREETING_REPEAT_WINDOW_MS).toISOString();
  const { data } = await (await adminClient())
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .gte("sent_at", since)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/** Quando a clínica (bot, atendente, template ou cron) escreveu por último nesta conversa. */
export async function lastClinicOutboundAt(conversationId: string): Promise<string | null> {
  const { data } = await (await adminClient())
    .from("messages")
    .select("sent_at")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .order("sent_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.sent_at as string | undefined) ?? null;
}

/** Push pra equipe (PWA /m/atendimento). Nunca lança — ver lib/web-push.ts. */
export async function notifyStaff(conversationId: string): Promise<void> {
  const { notifyStaffOfConversation } = await import("./web-push");
  await notifyStaffOfConversation(conversationId);
}
