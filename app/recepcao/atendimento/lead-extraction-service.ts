import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { isChatAiConfigured } from "@/lib/chat-llm";
import { findOrCreateOpenWhatsappDraft } from "@/lib/registration-drafts-bot";
import { getNonPatientMark } from "@/lib/non-patient-contacts";
import { getSingleRegistrationDraft } from "@/lib/reception-queue";
import { hasStrongJobSignal } from "@/lib/job-inquiry-pure";
import { formatConversationPhone } from "./format-phone";
import { extractLeadFromTranscript } from "./lead-ai-extraction";
import { extractFromConversationFiles } from "./lead-conversation-files";
import { EMAIL_RE } from "@/lib/email-format-pure";
import { ISO_DATE, mergeDocumentIntoLead } from "./lead-document-merge";
import { loadOpenDraftForPhone, persistChatExtractionToDraft } from "./lead-draft-loader";
import type { ExtractedLeadInfo } from "./lead-types";

const NON_PATIENT_BLOCKED = "Contato marcado como \"não é paciente\". Desfaça a marcação no painel ao lado para tratá-lo como lead.";

type ChatMessage = {
  sender_type: string | null;
  direction: string;
  body: string | null;
  media_url: string | null;
  sent_at: string | null;
};
type OpenDraft = NonNullable<Awaited<ReturnType<typeof loadOpenDraftForPhone>>>;

function documentsHaveIdentity(draft: OpenDraft | null): boolean {
  const docIdentity = draft?.extraction?.patient;
  return Boolean(docIdentity?.full_name && docIdentity.birth_date && ISO_DATE.test(docIdentity.birth_date));
}

function buildTranscript(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.body && m.body.trim().length > 0)
    .map((m) => `[${m.direction === "inbound" ? "Contato/Responsável" : "Atendente/Bot"}]: ${m.body}`)
    .join("\n");
}

/**
 * Chat -> IA -> documentos. O documento vence o chat em nome e nascimento
 * (mergeDocumentIntoLead); a extração do pré-cadastro tem prioridade sobre
 * baixar de novo do Twilio: ela já rodou sobre TODOS os arquivos da remessa
 * (o `media_url` de `messages` guarda só o primeiro anexo de cada mensagem) e
 * a mídia no Twilio expira, enquanto a nossa cópia no Storage não.
 */
async function resolveLeadData(
  conversation: { phone_number: string; contact_name: string | null },
  messages: ChatMessage[],
  inboundText: string,
  draft: OpenDraft | null,
  fallbackData: ExtractedLeadInfo,
): Promise<ExtractedLeadInfo> {
  const transcript = buildTranscript(messages);
  let data = fallbackData;

  // Se os documentos já entregaram nome E nascimento da criança, a IA sobre o chat só
  // acrescentaria queixa/origem — e o documento vence o chat nesses dois campos de
  // qualquer forma (mergeDocumentIntoLead). Pula a chamada e pega só o e-mail por regex;
  // a queixa vem do `complaint_hint` do documento, se houver.
  const identityFromDocs = documentsHaveIdentity(draft);
  if (identityFromDocs) {
    const inboundEmail = inboundText.match(/[^\s@,;:<>()]+@[^\s@,;:<>()]+\.[^\s@,;:<>()]+/)?.[0];
    if (inboundEmail && EMAIL_RE.test(inboundEmail)) data = { ...data, guardianEmail: inboundEmail.toLowerCase() };
  }

  if (transcript && !identityFromDocs) {
    const fromAi = await extractLeadFromTranscript(conversation, transcript, fallbackData.guardianPhone);
    if (fromAi) data = fromAi;
  }

  if (draft?.extraction) return mergeDocumentIntoLead(data, draft.extraction);
  const fromFiles = await extractFromConversationFiles(messages, transcript);
  return fromFiles ? mergeDocumentIntoLead(data, fromFiles) : data;
}

export async function extractLeadInfoFromChat(conversationId: string) {
  const supabase = await createClient();

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number, contact_name")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conversation) {
    return { success: false as const, error: "Conversa não encontrada." };
  }

  // Marcado à mão como "não é paciente" (dúvida, publicidade): não chama IA nem recria o card de Autorizações.
  const nonPatient = await getNonPatientMark(conversation.phone_number);
  if (nonPatient) {
    return {
      success: true as const,
      notApplicable: "nao_paciente" as const,
      nonPatientReason: nonPatient.reason,
      data: undefined,
      draft: null,
    };
  }

  const phoneFormatted = formatConversationPhone(conversation.phone_number);

  // Últimas mensagens (não as primeiras): numa conversa longa é no fim que a
  // família confirma nome e idade da criança.
  const { data: latestMessages } = await supabase
    .from("messages")
    .select("sender_type, direction, body, media_url, sent_at")
    .eq("conversation_id", conversationId)
    .order("sent_at", { ascending: false })
    .limit(80);
  const messages = (latestMessages ?? []).reverse();

  // Currículo/vaga de emprego: o bot (lib/twilio-faq-bot.ts) já responde e
  // encerra sozinho, sem IA — não é lead de matrícula e não tem nada pra
  // extrair. Reprocessar aqui com Gemini duplica o trabalho do bot e deixa a
  // recepção esperando uma análise que não serve pra nada; a mesma marca
  // conservadora do bot (hasStrongJobSignal) decide sem chamar IA nenhuma.
  const inboundText = messages
    .filter((m) => m.direction === "inbound" && m.body)
    .map((m) => m.body)
    .join(" ");
  if (inboundText && hasStrongJobSignal(inboundText)) {
    return { success: true as const, notApplicable: "emprego" as const, data: undefined, draft: null };
  }

  // Pré-cadastro aberto para este telefone: é onde os arquivos que a família
  // mandou por WhatsApp já estão guardados, com a extração da IA em
  // `extracted`. Consultar isso ANTES de reprocessar tudo do zero evita
  // refazer (e pagar) uma extração que já foi feita — e é a única forma de o
  // painel aproveitar o que o cadastro assistido já entendeu.
  const draft = await loadOpenDraftForPhone(supabase, conversation.phone_number);

  const fallbackData: ExtractedLeadInfo = {
    fullName: "",
    birthDate: "",
    guardianName: conversation.contact_name || "",
    guardianPhone: phoneFormatted,
    guardianEmail: "",
    guardianRelationship: "Mãe",
    origin: "WhatsApp",
    chiefComplaint: "",
  };

  const data =
    messages.length === 0 || !isChatAiConfigured()
      ? draft?.extraction
        ? mergeDocumentIntoLead(fallbackData, draft.extraction)
        : fallbackData
      : await resolveLeadData(conversation, messages as ChatMessage[], inboundText, draft, fallbackData);

  await persistChatExtractionToDraft(conversation.phone_number, draft?.info.id ?? null, data, conversation.contact_name);
  return { success: true as const, data, draft: draft?.info ?? null };
}

/**
 * Garante que o contato tem um rascunho na fila de Pendências e devolve o id
 * dele — chamado pelo botão "Resolver pendências" do painel do Atendimento.
 * Todo lead clicado deve aparecer na fila, mesmo quem nunca falou com o bot
 * de agendamento nem mandou documento ainda: aqui é só o dado de contato que
 * falta (nome/telefone) — a extração de conversa e de documentos já roda
 * antes (ao abrir o painel) e ao focar o cartão na fila.
 */
export async function openLeadPendency(conversationId: string) {
  const supabase = await createClient();

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversation) return { success: false as const, error: "Conversa não encontrada." };
  if (!conversation.phone_number) return { success: false as const, error: "Contato sem telefone." };
  if (await getNonPatientMark(conversation.phone_number)) {
    return { success: false as const, error: NON_PATIENT_BLOCKED };
  }

  const admin = createAdminClient();
  const draft = await findOrCreateOpenWhatsappDraft(admin, conversation.phone_number, { status: "pending" });
  if (!draft) return { success: false as const, error: "Não foi possível abrir a pendência deste contato." };

  revalidatePath("/recepcao/pacientes/pendencias");
  return { success: true as const, draftId: draft.id };
}

/**
 * Busca os dados completos do rascunho de pendência de um ÚNICO contato de conversa.
 * Usado para abrir a janela modal de pendência instantaneamente em ~30-50ms no Atendimento.
 */
export async function getLeadDraftByConversationId(conversationId: string) {
  const supabase = await createClient();

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .eq("id", conversationId)
    .maybeSingle();

  if (!conversation) return { success: false as const, error: "Conversa não encontrada." };
  if (!conversation.phone_number) return { success: false as const, error: "Contato sem telefone." };
  if (await getNonPatientMark(conversation.phone_number)) {
    return { success: false as const, error: NON_PATIENT_BLOCKED };
  }

  const admin = createAdminClient();
  const draftRecord = await findOrCreateOpenWhatsappDraft(admin, conversation.phone_number, { status: "pending" });
  if (!draftRecord) return { success: false as const, error: "Não foi possível abrir a pendência deste contato." };

  const draft = await getSingleRegistrationDraft(supabase, draftRecord.id, DEV_CLINIC_ID);
  if (!draft) return { success: false as const, error: "Não foi possível carregar as pendências do contato." };

  return { success: true as const, draft };
}
