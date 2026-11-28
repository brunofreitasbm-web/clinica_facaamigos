import twilio from "twilio";
import { isStopMessage } from "@/lib/portal-invite-pure";
import type { NextRequest } from "next/server";

import { DEV_CLINIC_ID } from "@/lib/constants";
import { CLINIC_NAME } from "@/lib/clinic-identity";
import {
  AUDIO_NOT_SUPPORTED_REPLY,
  collectMediaItems,
  isAudioOnlyMessage,
} from "@/lib/whatsapp-media-pure";
import {
  GREETING_REPEAT_WINDOW_MS,
  SITE_PREFILL_REPLIES,
  detectSitePrefill,
  isPureGreeting,
  sitePrefillIntent,
} from "@/lib/greeting-pure";
import { decideMenuReset, isInactiveForMenuReset } from "@/lib/menu-reset-pure";
import { detectHumanRequest } from "@/lib/human-request-pure";

/**
 * Cliente Twilio configurado via variáveis de ambiente.
 * Suporta inicialização com Account SID + Auth Token ou API Key + API Secret.
 */

export function getTwilioClient() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const apiKey = process.env.TWILIO_API_KEY;
  const apiSecret = process.env.TWILIO_API_SECRET;

  if (!accountSid || (!authToken && !apiSecret)) {
    return null;
  }

  try {
    if (authToken && accountSid) {
      return twilio(accountSid, authToken);
    }
    if (apiKey && apiSecret && accountSid) {
      return twilio(apiKey, apiSecret, { accountSid });
    }
    return null;
  } catch (error) {
    console.error("[Twilio Init Error]:", error);
    return null;
  }
}

/**
 * Verifica se as credenciais do Twilio estão devidamente configuradas no ambiente.
 */
export function isTwilioConfigured(): boolean {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN || process.env.TWILIO_API_SECRET;
  return Boolean(accountSid && authToken && accountSid.length > 5);
}

/**
 * Confere a assinatura X-Twilio-Signature contra o Auth Token da conta —
 * sem isso qualquer pessoa pode POSTar num webhook Twilio se passando pelo
 * Twilio. Compartilhado por todos os webhooks (mensagens, status de entrega,
 * voz): nenhum deles deve processar uma requisição sem essa checagem.
 *
 * `TWILIO_WEBHOOK_URL` cobre o caso comum de dev atrás de proxy/túnel (ngrok
 * etc.), onde a URL pública configurada no console Twilio difere de
 * `req.url`; em produção, deixe a variável vazia e a própria URL da
 * requisição é usada.
 *
 * `TWILIO_SKIP_SIGNATURE_VALIDATION=true` existe só para dev local sem túnel
 * (o Twilio nunca alcança localhost pra assinar de verdade) — nunca deve
 * valer "true" em produção.
 */
export function isValidTwilioSignature(req: NextRequest, params: Record<string, string>): boolean {
  if (process.env.TWILIO_SKIP_SIGNATURE_VALIDATION === "true") {
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[Twilio Signature] TWILIO_SKIP_SIGNATURE_VALIDATION=true ignorado em produção — validando assinatura normalmente.",
      );
    } else {
      return true;
    }
  }

  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const signature = req.headers.get("x-twilio-signature");
  if (!authToken || !signature) return false;

  const publicUrl = process.env.TWILIO_WEBHOOK_URL || req.url;
  return twilio.validateRequest(authToken, signature, publicUrl, params);
}

/**
 * Recorte para `twilio_conversations.last_message_preview` — texto puro
 * (sem quebras de linha) truncado, usado pela lista de conversas da inbox
 * pra não precisar reconsultar `messages`. `[mídia]` cobre o caso comum de
 * anexo sem legenda, que senão apareceria como prévia vazia.
 */
export function buildMessagePreview(body: string | null | undefined, hasMedia = false): string {
  const trimmed = (body ?? "").replace(/\s+/g, " ").trim();
  if (!trimmed) return hasMedia ? "[mídia]" : "";
  return trimmed.length > 120 ? `${trimmed.slice(0, 120)}…` : trimmed;
}

/**
 * Formata número de telefone para o padrão E.164 (ex: +5511999999999)
 */
export function formatE164Phone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) {
    return `+${digits}`;
  }
  if (digits.length <= 11) {
    return `+55${digits}`;
  }
  return `+${digits}`;
}

export interface SendMessageOptions {
  to: string;
  message: string;
  mediaUrl?: string[];
  /**
   * Template aprovado pela Meta (Twilio Content API) — obrigatório fora da
   * janela de 24h de serviço. Quando informado, `contentSid`+
   * `contentVariables` substituem `body` na chamada; `message` continua
   * sendo gravado em `messages.body` pra manter o histórico legível mesmo
   * que o envio real tenha sido via template. Usado pelo bot de acolhimento
   * de plano de saúde (lib/twilio-intake-bot.ts) via
   * TWILIO_INTAKE_TEMPLATE_CONTENT_SID; em sandbox (variável ausente) o
   * envio cai para mensagem livre, igual aos outros bots.
   */
  contentSid?: string;
  contentVariables?: Record<string, string>;
}

export interface SendMessageResult {
  success: boolean;
  messageId?: string;
  error?: string;
  /** Código de erro da Twilio (ex.: 63016 = fora da janela de 24h do
   * WhatsApp) — a RestException do SDK expõe isso em `.code`, mais
   * confiável que tentar casar substring na mensagem. */
  errorCode?: number;
  channel: "sms" | "whatsapp";
}

/** 63016/63024: mensagem livre bloqueada por estar fora da janela de 24h de
 * serviço do WhatsApp — só um template aprovado (Content API) pode reabrir a
 * conversa. */
export const WHATSAPP_WINDOW_CLOSED_ERROR_CODES = [63016, 63024];

/**
 * Mapeia a categoria do fluxo de comunicação para a variável de ambiente do Content SID correspondente na Twilio/Meta.
 */
export function getTwilioContentSidForCategory(category: string): string | undefined {
  switch (category) {
    case "otp":
      return process.env.TWILIO_OTP_TEMPLATE_CONTENT_SID;
    // OTP do portal da família por WhatsApp (template de autenticação; `{{1}}` = código). SMS é o reserva.
    case "otp_whatsapp":
      return process.env.TWILIO_OTP_WHATSAPP_TEMPLATE_CONTENT_SID;
    case "falta":
      return process.env.TWILIO_ABSENCE_TEMPLATE_CONTENT_SID;
    case "pre_anamnese":
      return process.env.TWILIO_ANAMNESIS_TEMPLATE_CONTENT_SID;
    case "triagem_convenio":
      return process.env.TWILIO_INTAKE_TEMPLATE_CONTENT_SID;
    case "nps":
      return process.env.TWILIO_NPS_TEMPLATE_CONTENT_SID;
    case "renovacao_guia":
      return process.env.TWILIO_RENEWAL_TEMPLATE_CONTENT_SID;
    // Abertura de contato genérica (janela de 24h fechada, assunto livre).
    case "abertura_contato":
      return process.env.TWILIO_CONTACT_OPENER_TEMPLATE_CONTENT_SID;
    case "reuniao_responsavel":
      return process.env.TWILIO_MEETING_TEMPLATE_CONTENT_SID;
    case "devolutiva_paciente":
      return process.env.TWILIO_PATIENT_FEEDBACK_TEMPLATE_CONTENT_SID;
    case "abertura_documentos":
      return process.env.TWILIO_DOCUMENTS_OPENER_TEMPLATE_CONTENT_SID;
    // Oferta automática de horários da 1ª avaliação (lib/evaluation-offer.ts).
    case "agendamento_avaliacao":
      return process.env.TWILIO_EVAL_OFFER_TEMPLATE_CONTENT_SID;
    case "lembrete_avaliacao":
      return process.env.TWILIO_EVAL_REMINDER_TEMPLATE_CONTENT_SID;
    case "confirmacao_d1":
      return process.env.TWILIO_EVAL_CONFIRM_TEMPLATE_CONTENT_SID;
    // Convite ao Portal da Família + cupom de boas-vindas (lib/portal-invite.ts). Template de marketing.
    case "convite_portal":
      return process.env.TWILIO_PORTAL_INVITE_TEMPLATE_CONTENT_SID;
    default:
      return undefined;
  }
}

/**
 * Envia mensagem SMS via Twilio
 */
export async function sendTwilioSMS(options: SendMessageOptions): Promise<SendMessageResult> {
  const client = getTwilioClient();
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;

  if (!client || !isTwilioConfigured()) {
    return {
      success: false,
      channel: "sms",
      error: "Twilio não está configurado no ambiente (.env.local com TWILIO_ACCOUNT_SID e TWILIO_AUTH_TOKEN)",
    };
  }

  if (!fromNumber) {
    return {
      success: false,
      channel: "sms",
      error: "Número remetente (TWILIO_PHONE_NUMBER) não foi informado no .env.local",
    };
  }

  const formattedTo = formatE164Phone(options.to);
  if (!formattedTo) {
    return {
      success: false,
      channel: "sms",
      error: "Número de destino inválido.",
    };
  }

  try {
    const res = await client.messages.create({
      body: options.message,
      from: fromNumber,
      to: formattedTo,
      mediaUrl: options.mediaUrl,
      ...(process.env.APP_URL ? { statusCallback: `${process.env.APP_URL}/api/webhooks/twilio/status` } : {}),
    });

    return {
      success: true,
      channel: "sms",
      messageId: res.sid,
    };
  } catch (error: unknown) {
    const errMessage = error instanceof Error ? error.message : String(error);
    console.error("[Twilio SMS Error]:", errMessage);
    return {
      success: false,
      channel: "sms",
      error: errMessage,
    };
  }
}

/**
 * Envia mensagem via WhatsApp usando o Twilio WhatsApp API / Sandbox
 */
export async function sendTwilioWhatsApp(options: SendMessageOptions): Promise<SendMessageResult> {
  const client = getTwilioClient();
  let fromNumber = process.env.TWILIO_WHATSAPP_NUMBER || process.env.TWILIO_PHONE_NUMBER;

  if (!client || !isTwilioConfigured()) {
    return {
      success: false,
      channel: "whatsapp",
      error: "Twilio não está configurado no ambiente (.env.local com TWILIO_ACCOUNT_SID e TWILIO_AUTH_TOKEN)",
    };
  }

  if (!fromNumber) {
    return {
      success: false,
      channel: "whatsapp",
      error: "Número do WhatsApp remetente (TWILIO_WHATSAPP_NUMBER) não foi informado no .env.local",
    };
  }

  // Garantir prefixo 'whatsapp:' no remetente e destinatário
  if (!fromNumber.startsWith("whatsapp:")) {
    const cleanFrom = formatE164Phone(fromNumber);
    fromNumber = `whatsapp:${cleanFrom}`;
  }

  let formattedTo = formatE164Phone(options.to);
  if (!formattedTo) {
    return {
      success: false,
      channel: "whatsapp",
      error: "Número de destino inválido.",
    };
  }
  if (!formattedTo.startsWith("whatsapp:")) {
    formattedTo = `whatsapp:${formattedTo}`;
  }

  try {
    const res = await client.messages.create({
      from: fromNumber,
      to: formattedTo,
      mediaUrl: options.mediaUrl,
      ...(options.contentSid
        ? { contentSid: options.contentSid, contentVariables: JSON.stringify(options.contentVariables ?? {}) }
        : { body: options.message }),
      ...(process.env.APP_URL ? { statusCallback: `${process.env.APP_URL}/api/webhooks/twilio/status` } : {}),
    });

    return {
      success: true,
      channel: "whatsapp",
      messageId: res.sid,
    };
  } catch (error: unknown) {
    const errMessage = error instanceof Error ? error.message : String(error);
    const errCode = typeof (error as { code?: unknown })?.code === "number" ? (error as { code: number }).code : undefined;
    console.error("[Twilio WhatsApp Error]:", errMessage);
    return {
      success: false,
      channel: "whatsapp",
      error: errMessage,
      errorCode: errCode,
    };
  }
}

/**
 * Consulta no banco os convênios cadastrados na clínica e formata a resposta para o WhatsApp/SMS.
 */
export async function getAcceptedInsurersFormatted(clinicId = DEV_CLINIC_ID): Promise<string> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();

    const { data: insurers, error } = await supabase
      .from("insurers")
      .select("id, name, ans_code")
      .eq("clinic_id", clinicId)
      .eq("active", true)
      .order("name");

    if (error) {
      console.error("[Twilio Chatbot] Erro ao buscar convênios:", error);
    }

    if (!insurers || insurers.length === 0) {
      return (
        "Olá! 💙 Boas-vindas ao *FaçaAmigos*!\n\n" +
        "Atualmente nossos atendimentos são na modalidade *Particular* com nota fiscal para *Reembolso* junto ao plano de saúde.\n\n" +
        "Responda por aqui se quiser agendar uma avaliação ou precisar de ajuda com a documentação! 🧩✨"
      );
    }

    const planList = insurers
      .map((ins) => `🔹 *${ins.name.trim()}*${ins.ans_code ? ` (ANS: ${ins.ans_code})` : ""}`)
      .join("\n");

    return (
      "Olá! 💙 Boas-vindas ao *FaçaAmigos*!\n\n" +
      "Atendemos os seguintes planos de saúde:\n\n" +
      `${planList}\n\n` +
      "Emitimos também nota fiscal e relatório para *Reembolso* caso o seu plano não esteja na lista.\n\n" +
      "Como podemos te ajudar hoje? 🧩✨"
    );
  } catch (err) {
    console.error("[Twilio Chatbot Exception]:", err);
    return (
      "Olá! 💙 Boas-vindas ao *FaçaAmigos*!\n\n" +
      "Atendemos planos de saúde parceiros e modalidade particular com reembolso.\n\n" +
      "Um de nossos atendentes responderá em instantes com todas as informações! 🤝✨"
    );
  }
}

export interface FindOrCreateConversationParams {
  phoneNumber: string;
  /** Ausente quando o número ainda não casa com nenhum `guardians.phone` — a
   * conversa nasce como `kind='lead'` para a recepção enxergar quem procurou a
   * clínica (ver migration 20260909100000_twilio_lead_conversations). */
  patientId?: string | null;
  guardianId?: string;
}

/**
 * Busca (ou cria) a conversa (`twilio_conversations`) associada a um número de
 * telefone. Usada tanto pelo webhook de entrada quanto pela Central de
 * Atendimento (`/recepcao/atendimento`) para agrupar as mensagens em threads.
 */
export async function findOrCreateConversation(params: FindOrCreateConversationParams) {
  const { phoneNumber, patientId, guardianId } = params;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  const { data: existingRows } = await supabase
    .from("twilio_conversations")
    .select("*")
    .eq("phone_number", phoneNumber)
    .order("created_at", { ascending: false })
    .limit(1);

  const existing = existingRows?.[0];
  // Lead que virou paciente: promove a thread existente em vez de abrir uma
  // segunda conversa para o mesmo telefone.
  if (existing) {
    if (patientId && !existing.patient_id) {
      const { data: promoted } = await supabase
        .from("twilio_conversations")
        .update({ patient_id: patientId, guardian_id: guardianId ?? null, kind: "patient" })
        .eq("id", existing.id)
        .select("*")
        .single();
      return promoted ?? existing;
    }
    return existing;
  }

  const { data: created, error } = await supabase
    .from("twilio_conversations")
    .insert({
      phone_number: phoneNumber,
      patient_id: patientId ?? null,
      guardian_id: guardianId ?? null,
      clinic_id: DEV_CLINIC_ID,
      kind: patientId ? "patient" : "lead",
    })
    .select("*")
    .single();

  if (error || !created) {
    throw new Error(`Falha ao criar conversa Twilio: ${error?.message ?? "erro desconhecido"}`);
  }

  return created;
}

/**
 * Normaliza um telefone BR para DDD + 8 dígitos, descartando o "9" extra que
 * o celular ganhou por convenção (ex: (11) 98888-7777 e (11) 8888-7777 são o
 * mesmo número). Sem isso, um cadastro antigo sem o 9 nunca reconhece a
 * mensagem do WhatsApp (que sempre manda com o 9), e a conversa cai como
 * lead mesmo sendo paciente.
 */
function normalizeBrLocalPhone(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) {
    digits = digits.slice(2);
  }
  if (digits.length === 11) {
    // DDD (2 dígitos) + 9 + número (8 dígitos) -> descarta o 9.
    return digits.slice(0, 2) + digits.slice(3);
  }
  return digits;
}

/**
 * Resolve o paciente (e responsável, quando possível) a partir de um número
 * de telefone — mesma lógica de resolução já usada pela máquina de estados de
 * anamnese (busca em `guardians.phone`).
 */
export async function resolvePatientFromPhone(phone: string): Promise<{ patientId: string; guardianId?: string } | null> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  // `guardians.phone` nem sempre está em E.164 (formulários antigos gravam
  // em formato BR cru) — comparar só pelo E.164 exato perde conversas. Filtra
  // no banco pelos últimos 8 dígitos (bem menos seletivo, mas barato o
  // bastante pro volume desta tabela) e confirma em memória comparando
  // DDD + 8 dígitos, ignorando o "9" opcional de celular dos dois lados, pra
  // não colar números diferentes que só coincidem no sufixo nem perder um
  // cadastro antigo sem o 9.
  const last8 = phone.replace(/\D/g, "").slice(-8);
  if (last8.length < 8) return null;

  const { data: guardians } = await supabase
    .from("guardians")
    .select("id, patient_id, phone")
    .ilike("phone", `%${last8}`);

  const normalizedPhone = normalizeBrLocalPhone(phone);
  const guardian = (guardians ?? []).find((g) => normalizeBrLocalPhone(g.phone) === normalizedPhone);
  if (!guardian) return null;

  return { patientId: guardian.patient_id, guardianId: guardian.id };
}

// Etapas de chatbot_sessions em que outro bot já está esperando um anexo
// (PDF/foto) do telefone — se estiver numa delas, a ingestão de mídia "a frio"
// (passo 0.7) não deve interceptar a mensagem, senão o anexo nunca chega ao
// fluxo que o pediu. As etapas abaixo são do bot de anamnese
// (lib/twilio-anamnesis-bot.ts); os steps `intake_*` (bot de acolhimento de
// plano de saúde, lib/twilio-intake-bot.ts) já são tratados antes, no passo
// 0.6, mas também entram aqui como rede de segurança.
const ANAMNESIS_AWAITING_ATTACHMENT_STEPS = new Set([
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

async function readSessionStep(phone: string): Promise<string> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const { data } = await createAdminClient()
      .from("chatbot_sessions")
      .select("current_step")
      .eq("phone_number", phone)
      .maybeSingle();
    return data?.current_step ?? "";
  } catch {
    return "";
  }
}

async function checkAwaitingAttachmentDirectly(phone: string): Promise<boolean> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("chatbot_sessions")
      .select("current_step")
      .eq("phone_number", phone)
      .maybeSingle();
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
async function hasRecentOutbound(conversationId: string | null): Promise<boolean> {
  if (!conversationId) return false;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();
  const since = new Date(Date.now() - GREETING_REPEAT_WINDOW_MS).toISOString();
  const { data } = await supabase
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .gte("sent_at", since)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/** Quando a clínica (bot, atendente, template ou cron) escreveu por último nesta conversa. */
async function lastClinicOutboundAt(conversationId: string | null): Promise<string | null> {
  if (!conversationId) return null;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data } = await createAdminClient()
    .from("messages")
    .select("sent_at")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .order("sent_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.sent_at as string | undefined) ?? null;
}

/** Push pra equipe (PWA /m/atendimento). Nunca lança — ver lib/web-push.ts. */
async function notifyStaff(conversationId: string): Promise<void> {
  const { notifyStaffOfConversation } = await import("./web-push");
  await notifyStaffOfConversation(conversationId);
}

/**
 * Processa a mensagem recebida e retorna a resposta gerada pelo Chatbot.
 */
export async function handleTwilioIncomingMessage(params: {
  from: string;
  body: string;
  mediaUrl0?: string;
  mediaContentType0?: string;
  /** Todos os anexos da mensagem (NumMedia/MediaUrl{i}), não só o primeiro —
   * usado pela mídia "a frio" (passo 0.7) e pelo bot de anamnese, que guarda
   * todos os anexos da etapa. Opcional: quem chama sem media (ex.: o painel
   * de teste do chatbot) simplesmente não aciona esse fluxo. */
  media?: { url: string; contentType?: string }[];
  /** SID da mensagem (MessageSid) que a Twilio manda no webhook — usado para
   * deduplicar reentregas: quando o processamento (Gemini incluso) passa dos
   * ~15s de timeout do webhook, a Twilio reenvia a MESMA mensagem, e sem
   * dedupe ela era processada (e respondida) duas vezes. Opcional: quem
   * chama sem SID (painel de teste) não passa pela checagem. */
  messageSid?: string;
  /** `ButtonPayload`/`ListId` da Twilio: resposta por toque em botão ou item de lista. */
  buttonPayload?: string;
  listId?: string;
}): Promise<{ replyMessage: string; intent: string; concluded?: boolean }> {
  const { from, body, mediaUrl0, mediaContentType0, media, messageSid, buttonPayload, listId } = params;
  const phone = formatE164Phone(from.replace("whatsapp:", ""));

  // PARAR global: quem pede para parar sai dos disparos em massa (convite ao Portal etc.). Só registra; o fluxo
  // em andamento (oferta de avaliação, anamnese) continua tratando a resposta do jeito dele.
  if (isStopMessage(body)) {
    try {
      const { createAdminClient } = await import("@/lib/supabase/admin");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (createAdminClient() as any)
        .from("whatsapp_opt_outs")
        .upsert({ phone_e164: phone.replace(/\D/g, ""), source: "resposta_parar" }, { onConflict: "phone_e164", ignoreDuplicates: true });
    } catch (err) {
      console.error("[Twilio] Falha ao registrar opt-out:", err);
    }
  }

  // 0. Central Multicanal: resolve/cria a conversa e, se um humano já assumiu
  // a conversa, não deixa o bot responder. NPS Externo agora é só via portal
  // da família (submit_nps_response), não há mais resposta de NPS por
  // WhatsApp a interceptar aqui.
  //
  // Desde a migration 20260909100000 isto roda para TODO mundo, não só para
  // quem já é paciente: número sem cadastro abre uma conversa `kind='lead'`,
  // que é justamente quem pergunta sobre convênios e valores. Antes essas
  // mensagens não eram persistidas e a recepção nunca via quem procurou a
  // clínica.
  let conversationId: string | null = null;
  let patientId: string | null = null;
  let guardianId: string | null = null;
  let conversationKind: "lead" | "patient" | null = null;

  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();

    const resolved = await resolvePatientFromPhone(phone);
    patientId = resolved?.patientId ?? null;
    guardianId = resolved?.guardianId ?? null;
    const conversation = await findOrCreateConversation({
      phoneNumber: phone,
      patientId,
      guardianId: resolved?.guardianId,
    });
    conversationId = conversation.id;
    conversationKind = conversation.kind === "patient" ? "patient" : "lead";

    // Dedupe: grava a mensagem ANTES de qualquer outra coisa, com o SID da
    // Twilio (índice único parcial idx_messages_twilio_sid). Se a Twilio já
    // entregou este SID (reenvio por timeout), o insert cai numa violação de
    // unicidade — aborta o processamento sem tocar unread_count nem rodar
    // nenhum bot de novo, mas ainda responde 200 (evita nova reentrega).
    const { error: insertError } = await supabase.from("messages").insert({
      patient_id: resolved?.patientId ?? null,
      guardian_id: resolved?.guardianId ?? null,
      conversation_id: conversation.id,
      sender_type: "user",
      channel: "whatsapp",
      direction: "inbound",
      body,
      media_url: mediaUrl0 || null,
      sent_at: new Date().toISOString(),
      twilio_sid: messageSid || null,
    });

    if (insertError) {
      // 23505 = unique_violation (Postgres) — reentrega da mesma mensagem.
      if (insertError.code === "23505") {
        return { replyMessage: "", intent: "duplicate_delivery" };
      }
      throw insertError;
    }

    const nowIso = new Date().toISOString();
    await supabase
      .from("twilio_conversations")
      .update({
        last_message_at: nowIso,
        // Só mensagem do CONTATO conta pra janela de serviço de 24h do
        // WhatsApp — respostas do bot/agente não reabrem a janela.
        last_inbound_at: nowIso,
        last_message_preview: buildMessagePreview(body, Boolean(mediaUrl0 || (media && media.length > 0))),
        // Conversa encerrada pela Central volta para a fila quando o contato
        // escreve de novo — senão a mensagem ficaria escondida no filtro
        // "Encerradas".
        ...(conversation.status === "closed" ? { status: "open" } : {}),
      })
      .eq("id", conversation.id);
    // Incremento atômico — ver increment_conversation_unread (migration
    // 20260924000000): ler e escrever unread_count em dois passos perdia
    // incrementos quando duas mensagens chegavam quase juntas.
    await supabase.rpc("increment_conversation_unread", { p_conversation_id: conversation.id });

    // 0.6 Máquina de estados do bot de ACOLHIMENTO DE PLANO DE SAÚDE
    // (lib/twilio-intake-bot.ts) — roda antes da ingestão genérica de
    // "cadastro assistido por IA" porque os documentos que ele coleta
    // (laudo/guia) têm um destino próprio (insurance_intake_lead_files,
    // vinculados ao lead) e uma resposta guiada (perguntando o que falta,
    // recebendo PRONTO). Roda mesmo com a conversa assumida por um
    // humano, mesma justificativa da ingestão de rascunhos: o documento
    // precisa entrar na fila de qualquer forma.
    // Mídia de quem já é paciente e que os bots 0.6/0.65 vão "engolir" (eles
    // respondem e retornam antes da ingestão a frio): espelha na aba Documentos.
    // Exceção: `intake_awaiting_documents` — ali o arquivo é do lead e só entra
    // no prontuário depois da aprovação da supervisão.
    const hasMedia = Boolean(media && media.length > 0);
    // 0.55 Reinício do menu após 48 h de silêncio do contato: descarta a sessão
    // de fluxo esquecida (AGENDAR, pré-anamnese, acolhimento...) e manda o menu
    // do zero, valendo também para paciente. Roda antes dos passos 0.6/0.65,
    // senão a sessão velha captura o "Oi". Não age com humano na conversa, com o
    // bot pausado, nem em mensagem com anexo (o documento segue para o bot dono).
    // `conversation.last_inbound_at` ainda é o da mensagem ANTERIOR (o update
    // acima só afeta o banco).
    // Só reinicia quando a pessoa começa do zero: toque em botão/lista, ou texto logo
    // depois de um template/mensagem da clínica, é RESPOSTA a nós e segue o fluxo
    // (decideMenuReset). Antes o menu engolia o "Quero agendar" do aviso de plano
    // autorizado e a família tinha de tocar de novo.
    if (conversation.is_bot_active && !hasMedia && isInactiveForMenuReset(conversation.last_inbound_at, Date.now())) {
      try {
        const { getChatbotSettings: loadBotSettings } = await import("./twilio-faq-bot");
        if ((await loadBotSettings(DEV_CLINIC_ID)).botEnabled) {
          const { data: session } = await supabase
            .from("chatbot_sessions")
            .select("current_step, flow, updated_at")
            .eq("phone_number", phone)
            .maybeSingle();
          const decision = decideMenuReset({
            previousInboundAt: conversation.last_inbound_at,
            lastClinicOutboundAt: await lastClinicOutboundAt(conversationId),
            hasInteractiveReply: Boolean(buttonPayload || listId),
            session,
            sessionUpdatedAt: session?.updated_at ?? null,
            nowMs: Date.now(),
          });
          if (decision.discardSession) {
            await supabase
              .from("chatbot_sessions")
              .update({ current_step: "idle", flow: null, lead_id: null, collected_data: {}, updated_at: new Date().toISOString() })
              .eq("phone_number", phone);
          }
          if (decision.sendMenu) {
            const { sendMainMenu } = await import("./welcome-menu");
            const menu = await sendMainMenu({ phone, conversationId });
            return { intent: "menu_inicial", replyMessage: menu.replyMessage };
          }
        }
      } catch (err) {
        console.error("[Twilio Menu Reset Error]:", err);
      }
    }

    const stepBeforeBots = hasMedia && patientId ? await readSessionStep(phone) : "";
    const mirrorIfPatient = async () => {
      if (!hasMedia || !patientId || !media) return;
      const { mirrorWhatsappMediaToPatient } = await import("./whatsapp-cold-media");
      await mirrorWhatsappMediaToPatient({ from, media });
    };

    try {
      const { processIntakeBotStep } = await import("./twilio-intake-bot");
      const intakeResult = await processIntakeBotStep({ from, body, media });
      if (intakeResult.handled) {
        if (stepBeforeBots !== "intake_awaiting_documents") await mirrorIfPatient();
        return { intent: "acolhimento_plano_saude", replyMessage: intakeResult.replyMessage };
      }
    } catch (err) {
      console.error("[Twilio Intake Bot Error]:", err);
    }

    // 0.65 Oferta automática de horários da 1ª avaliação (plano autorizou →
    // template → 3 horários → supervisão confirma). Também roda com a
    // conversa assumida por humano: a sessão só existe enquanto a oferta
    // está viva, e escalonar libera a sessão.
    try {
      const { processEvaluationOfferStep } = await import("./evaluation-offer");
      const offerResult = await processEvaluationOfferStep({ from, body, buttonPayload, listId });
      if (offerResult.handled) {
        await mirrorIfPatient();
        return { intent: "oferta_primeira_avaliacao", replyMessage: offerResult.replyMessage };
      }
    } catch (err) {
      console.error("[Twilio Evaluation Offer Bot Error]:", err);
    }

    // 0.7 Mídia "a frio": TODA foto/PDF que chega e que nenhum bot está
    // esperando é guardada — não depende de fluxo de agendamento nem de
    // palavra-gatilho, e também roda com a conversa assumida por um humano
    // (aí em silêncio: o documento entra igual, sem resposta do bot). Se o
    // responsável já é cadastrado, o arquivo vai direto ao paciente; se o
    // telefone é desconhecido, vira rascunho e a extração por IA roda em
    // segundo plano (lib/whatsapp-cold-media.ts). As etapas em que outro bot
    // espera o anexo (anamnese/acolhimento) seguem para o bot dono.
    if (media && media.length > 0) {
      try {
        const awaitingAttachmentDirectly = await checkAwaitingAttachmentDirectly(phone);
        const { handleColdWhatsappMedia } = await import("./whatsapp-cold-media");
        const cold = await handleColdWhatsappMedia({
          from,
          body,
          media,
          botActive: conversation.is_bot_active,
          awaitingAttachmentDirectly,
          knownPatient: Boolean(patientId),
        });
        if (cold) return { intent: "cadastro_documentos", replyMessage: cold.replyMessage };
      } catch (err) {
        console.error("[Twilio Cold Media Ingest Error]:", err);
      }
    }

    // 0.75 Resposta ao convite "quer continuar de onde paramos?" (cron handoff-resume):
    // vem ANTES do gate humano porque o bot ainda está desligado quando o lead responde.
    // Só age se um convite foi enviado e a mensagem é SIM/MENU; o resto segue normal.
    if (!hasMedia && body.trim()) {
      try {
        const { handleResumeReply } = await import("./handoff-resume");
        const resumed = await handleResumeReply({ conversationId: conversation.id, phone, body });
        if (resumed?.handled) return { intent: resumed.intent, replyMessage: resumed.replyMessage };
      } catch (err) {
        console.error("[Twilio Handoff Resume Reply Error]:", err);
      }
    }

    if (!conversation.is_bot_active) {
      await notifyStaff(conversation.id);
      // Com humano na conversa o bot só responde FATO fixo (endereço/horário do
      // clinic_faq): era a recepção digitando o endereço à mão. O bot continua
      // pausado; a equipe segue avisada acima. Chave-geral desligada = silêncio.
      try {
        const { getChatbotSettings: loadSettings, answerFixedFactWhileHumanHandling } = await import("./twilio-faq-bot");
        if ((await loadSettings(DEV_CLINIC_ID)).botEnabled) {
          const fact = await answerFixedFactWhileHumanHandling({ body, conversationId: conversation.id, conversationKind });
          if (fact) return fact;
        }
      } catch (err) {
        console.error("[Twilio Fixed Fact While Human Error]:", err);
      }
      return { replyMessage: "", intent: "human_handled" };
    }

    // Chave-geral do bot (aba Chatbot > Configurações, restrita a
    // Supervisão/Gestão) — pausa TODO o atendimento automático de uma vez,
    // mesmo comportamento do toggle por conversa acima. Documentos e o
    // acolhimento de plano de saúde já foram tratados nos passos 0.6/0.7
    // antes deste ponto, então continuam funcionando mesmo com o bot
    // pausado (mesma exceção que já valia para is_bot_active).
    const { getChatbotSettings } = await import("./twilio-faq-bot");
    const settings = await getChatbotSettings(DEV_CLINIC_ID);
    if (!settings.botEnabled) {
      await notifyStaff(conversation.id);
      return { replyMessage: "", intent: "human_handled" };
    }

    // 0.8 Nota de voz: nenhum canal nosso transcreve áudio, então a mensagem
    // seguiria para o FAQ com `body` vazio e morreria em silêncio. Avisa em
    // texto (uma única resposta) e deixa a conversa na fila da recepção.
    const audioItems = collectMediaItems({ media, mediaUrl0, mediaContentType0 });
    if (isAudioOnlyMessage(audioItems, body)) {
      return { intent: "audio_nao_suportado", replyMessage: AUDIO_NOT_SUPPORTED_REPLY };
    }

    // 0.9 Menu inicial: escolha numa lista/botão (ou número/título digitado),
    // VOLTAR e MENU. Só age com o telefone fora de outro fluxo do bot, então
    // nunca atravessa o AGENDAR, a oferta de horários nem a pré-anamnese. Uma
    // falha aqui não derruba o atendimento: segue para os demais bots.
    if (!(media && media.length > 0)) {
      try {
        const { processWelcomeMenuStep } = await import("./welcome-menu");
        const menuResult = await processWelcomeMenuStep({ from, body, listId, buttonPayload, conversationId });
        if (menuResult.handled) return { intent: menuResult.intent, replyMessage: menuResult.replyMessage };
      } catch (err) {
        console.error("[Twilio Welcome Menu Error]:", err);
      }
    }
  } catch (err) {
    console.error("[Twilio Central Multicanal Error]:", err);
    // Fail-closed: se a Central (passo 0) falhou, o gate humano
    // (`is_bot_active`) e a chave-geral do bot (`chatbot_settings.bot_enabled`)
    // não puderam ser checados. Sem essa garantia, deixar os bots abaixo
    // responderem arriscaria o bot falar por cima de um humano que já
    // assumiu a conversa — melhor não responder nada e deixar para
    // investigação/reenvio da Twilio do que responder errado.
    return { replyMessage: "", intent: "pipeline_error" };
  }

  // 0.4 Tentar processar via Máquina de Estados de Faltas (Remarcação Automática)
  try {
    const { processAbsenceBotStep } = await import("./twilio-absence-bot");
    const sessionRes = await (await import("@/lib/supabase/admin")).createAdminClient().from("chatbot_sessions").select("current_step, collected_data").eq("phone_number", phone).maybeSingle();
    
    if (sessionRes.data && sessionRes.data.current_step?.startsWith("absence_")) {
      const absenceResult = await processAbsenceBotStep(phone, body, sessionRes.data);
      if (absenceResult.handled) {
        return {
          intent: "remarcacao_falta",
          replyMessage: absenceResult.replyMessage,
        };
      }
    }
  } catch (err) {
    console.error("[Twilio Absence Bot Error]:", err);
  }

  // 0.5 Tentar processar via Máquina de Estados do PRÉ-preenchimento de
  // Anamnese assíncrona (disparado no agendamento da avaliação, ver
  // lib/anamnesis-prefill.ts). Roda antes do fluxo de agendamento porque os
  // dois compartilham `chatbot_sessions` por telefone — só um fluxo ativo
  // por vez, e este só "pega" a mensagem se o telefone já estiver numa
  // sessão pre_anamnesis_*.
  try {
    const { processPreAnamnesisStep } = await import("./twilio-preanamnesis-bot");
    const preAnamnesisResult = await processPreAnamnesisStep({ from, body, buttonPayload });

    if (preAnamnesisResult.handled) {
      return {
        intent: "pre_anamnese_assincrona",
        replyMessage: preAnamnesisResult.replyMessage,
      };
    }
  } catch (err) {
    console.error("[Twilio Pre-Anamnesis Bot Error]:", err);
  }

  // 1. Tentar processar via Máquina de Estados do Agendamento de Anamnese (WhatsApp)
  try {
    const { processAnamnesisChatbotStep } = await import("./twilio-anamnesis-bot");
    const anamnesisResult = await processAnamnesisChatbotStep({
      from,
      body,
      mediaUrl0,
      mediaContentType0,
      media,
      conversationId,
    });

    if (anamnesisResult.handled) {
      if (anamnesisResult.escalate && conversationId) {
        const { escalateConversation } = await import("./twilio-faq-bot");
        await escalateConversation(conversationId, "pediu_humano", anamnesisResult.resume ?? null);
      }
      return {
        intent: "agendamento_anamnese",
        replyMessage: anamnesisResult.replyMessage,
      };
    }
  } catch (err) {
    console.error("[Twilio Anamnesis Bot Error]:", err);
  }

  // 1.4 Pedido de atendente em frase solta ("queria falar com alguém sobre a guia"), sem
  // depender da IA (cai em ~12% das chamadas e, com a cota estourada, o pedido virava
  // fallback mudo). Vem antes do menu: quem pede uma pessoa não precisa ver opções primeiro.
  // Só texto — anexo segue para o bot dono do documento.
  try {
    if (conversationId && !(media && media.length > 0) && detectHumanRequest(body)) {
      const { escalateConversation, isWithinBusinessHoursNow, OUT_OF_HOURS_ESCALATION_SUFFIX } = await import("./twilio-faq-bot");
      await escalateConversation(conversationId, "pediu_humano", null);
      const open = await isWithinBusinessHoursNow(DEV_CLINIC_ID);
      return {
        intent: "pediu_humano",
        replyMessage:
          "Certo! 💙 Chamei a nossa equipe, que continua o atendimento por aqui em horário comercial." +
          (open ? "" : OUT_OF_HOURS_ESCALATION_SUFFIX),
      };
    }
  } catch (err) {
    console.error("[Twilio Human Request Error]:", err);
  }

  // 1.5 Saudação inicial SEM IA (lib/greeting-pure.ts): mensagem que é só
  // "Oi"/"Bom dia" ou o texto pré-preenchido do botão do site recebe a resposta
  // padrão na hora — sem Gemini (latência acima do timeout de 15s do webhook) e
  // sem gastar a cota diária. Roda depois das máquinas de estado, então quem
  // está no meio de um fluxo nunca é interceptado. Se a clínica já respondeu
  // nesta conversa há pouco, não repete as boas-vindas: segue para o FAQ, cujo
  // prompt já considera o histórico.
  try {
    // Menu inicial: todo contato novo (nenhuma resposta da clínica nas últimas
    // 6 h) recebe o menu, qualquer que seja a mensagem de acionamento (texto
    // livre, pergunta ou botão do site) — a resposta vem depois da escolha. Quem
    // já é paciente só recebe o menu numa saudação pura; a pergunta dele segue
    // para o agente de FAQ, com o histórico.
    const isPatient = conversationKind === "patient";
    if ((!isPatient || isPureGreeting(body)) && !(await hasRecentOutbound(conversationId))) {
      const { sendMainMenu } = await import("./welcome-menu");
      const menu = await sendMainMenu({ phone, conversationId });
      return { intent: "menu_inicial", replyMessage: menu.replyMessage };
    }
    // Botões "lista de espera", "mapeamento" e "menor de 4 anos" do site, quando
    // o menu não cabe (conversa em andamento ou paciente): o texto pronto já diz
    // o que a pessoa quer — resposta fixa própria, sem IA.
    const prefill = detectSitePrefill(body);
    if (prefill && prefill !== "info") {
      return { intent: sitePrefillIntent(prefill), replyMessage: SITE_PREFILL_REPLIES[prefill] };
    }
  } catch (err) {
    console.error("[Twilio Initial Greeting Error]:", err);
  }

  // 2. Agente conversacional de FAQ (lib/twilio-faq-bot.ts): responde dúvidas
  // recorrentes (convênios, terapias, valores, endereço) com base na tabela
  // `clinic_faq` e no histórico da thread, e escala para a recepção quando a
  // informação não está na base, o assunto é clínico ou pedem um humano.
  //
  // Substituiu um matcher de palavra-chave + prompt fixo que existiam aqui: o
  // matcher era largo demais (bastava "quais" ou "atende" na frase) e o prompt
  // não recebia histórico, então cada mensagem era tratada isoladamente.
  try {
    const { processFaqBotStep } = await import("./twilio-faq-bot");
    const faqResult = await processFaqBotStep({ phone, body, conversationId, patientId, guardianId, conversationKind });
    if (faqResult.handled) {
      return { intent: faqResult.intent, replyMessage: faqResult.replyMessage, concluded: faqResult.concluded };
    }
  } catch (faqErr) {
    console.error("[Twilio FAQ Bot Error]:", faqErr);
  }

  // 3. Resposta padrão amigável (fallback estático — Gemini indisponível,
  // sem chave configurada ou teto diário de respostas atingido). Editável
  // na aba Chatbot > Configurações (chatbot_settings.greeting_fallback);
  // em branco, usa o texto padrão abaixo.
  try {
    const { getChatbotSettings } = await import("./twilio-faq-bot");
    const settings = await getChatbotSettings(DEV_CLINIC_ID);
    if (settings.greetingFallback) {
      return { intent: "atendimento_geral", replyMessage: settings.greetingFallback };
    }
  } catch (err) {
    console.error("[Twilio Greeting Fallback Settings Error]:", err);
  }

  // Quem já conversou com a clínica nas últimas horas não recebe as
  // boas-vindas de novo: era a saudação repetida em 51 de 81 conversas
  // (o Gemini devolve 503 em ~12% das chamadas e cada falha caía aqui).
  // "CONVÊNIOS" saiu: nunca foi um comando reconhecido.
  try {
    if (await hasRecentOutbound(conversationId)) {
      return { intent: "atendimento_geral", replyMessage: FALLBACK_SHORT_REPLY };
    }
  } catch (err) {
    console.error("[Twilio Fallback Recent Outbound Error]:", err);
  }

  return {
    intent: "atendimento_geral",
    replyMessage:
      `Olá! 💙 Boas-vindas ao *${CLINIC_NAME}*! 🧩\n\n` +
      "• Para ver as opções, responda *MENU*.\n\n" +
      "Ou escreva sua dúvida por aqui! ✨",
  };
}

const FALLBACK_SHORT_REPLY =
  "Não consegui responder agora. 💙 Para ver as opções, responda *MENU*.";


