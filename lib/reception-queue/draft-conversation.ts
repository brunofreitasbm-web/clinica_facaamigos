import { MISSING_DOCUMENT_TEMPLATES, parseTemplateKey, templateKeyFor } from "@/lib/document-request-templates";
import type { Supa } from "@/lib/supa";
import type { PendingDraftDocumentRequest, PendingDraftMessage } from "./draft-types";

/** Quantas mensagens da conversa acompanham cada rascunho na fila. */
const DRAFT_TRANSCRIPT_LIMIT = 12;

/**
 * Últimas mensagens trocadas com cada telefone que mandou rascunho, pra fila
 * de pendências mostrar o contexto da conversa sem obrigar a recepção a abrir
 * o módulo de Atendimento. Uma consulta por tabela (conversas, mensagens) —
 * não uma por rascunho.
 */
export async function getDraftConversationMessages(
  supabase: Supa,
  phones: string[],
): Promise<Map<string, PendingDraftMessage[]>> {
  const byPhone = new Map<string, PendingDraftMessage[]>();
  if (phones.length === 0) return byPhone;

  const { data: conversations } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .in("phone_number", phones);
  if (!conversations || conversations.length === 0) return byPhone;

  const phoneByConversation = new Map(conversations.map((c) => [c.id, c.phone_number]));

  const { data: messages } = await supabase
    .from("messages")
    .select("conversation_id, direction, body, media_url, sent_at")
    .in("conversation_id", [...phoneByConversation.keys()])
    .order("sent_at", { ascending: false })
    .limit(DRAFT_TRANSCRIPT_LIMIT * phoneByConversation.size);

  for (const m of messages ?? []) {
    // sent_at é nullable no schema; sem data a mensagem não tem como ser
    // situada na conversa, então fica de fora.
    if (!m.conversation_id || !m.sent_at) continue;
    const phone = phoneByConversation.get(m.conversation_id);
    if (!phone) continue;
    const list = byPhone.get(phone) ?? [];
    byPhone.set(phone, list);
    // Vem em ordem decrescente: empilha até o teto e inverte no fim.
    if (list.length >= DRAFT_TRANSCRIPT_LIMIT) continue;
    list.push({
      direction: m.direction === "inbound" ? "inbound" : "outbound",
      body: m.body ?? "",
      sentAt: m.sent_at,
      hasMedia: Boolean(m.media_url),
    });
  }

  for (const list of byPhone.values()) list.reverse();
  return byPhone;
}

/**
 * Cobranças de documento pendente já enviadas para cada telefone
 * (app/recepcao/pacientes/pendencias/document-request-actions.ts grava
 * `messages.template_key = documento_pendente:<key>`). Consulta separada da
 * do histórico de conversa de propósito: o transcrito é cortado nas últimas
 * DRAFT_TRANSCRIPT_LIMIT mensagens, e uma cobrança de três dias atrás — que é
 * exatamente a que interessa saber antes de cobrar de novo — já teria caído
 * fora dele.
 */
export async function getDraftDocumentRequests(
  supabase: Supa,
  phones: string[],
): Promise<Map<string, PendingDraftDocumentRequest[]>> {
  const byPhone = new Map<string, PendingDraftDocumentRequest[]>();
  if (phones.length === 0) return byPhone;

  const { data: conversations } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .in("phone_number", phones);
  if (!conversations || conversations.length === 0) return byPhone;

  const phoneByConversation = new Map(conversations.map((c) => [c.id, c.phone_number]));

  const { data: messages } = await supabase
    .from("messages")
    .select("conversation_id, template_key, sent_at")
    .in("conversation_id", [...phoneByConversation.keys()])
    // .in() e não .like(): LIKE não é leakproof, a RLS rodaria em todas as mensagens antes do filtro.
    .in("template_key", MISSING_DOCUMENT_TEMPLATES.map((t) => templateKeyFor(t.key)))
    .order("sent_at", { ascending: false });

  for (const m of messages ?? []) {
    if (!m.conversation_id || !m.sent_at) continue;
    const phone = phoneByConversation.get(m.conversation_id);
    if (!phone) continue;
    const key = parseTemplateKey(m.template_key);
    if (!key) continue;
    const list = byPhone.get(phone) ?? [];
    byPhone.set(phone, list);
    // Vem em ordem decrescente: a primeira de cada tipo é a mais recente.
    if (list.some((r) => r.key === key)) continue;
    list.push({ key, sentAt: m.sent_at });
  }

  return byPhone;
}
