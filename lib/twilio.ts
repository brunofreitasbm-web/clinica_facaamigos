import twilio from "twilio";
import type { NextRequest } from "next/server";

import { DEV_CLINIC_ID } from "@/lib/constants";
import { lastPhoneDigits8, normalizeBrLocalPhone } from "@/lib/phone";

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
    // OTP do portal da família por WhatsApp (template de autenticação; `{{1}}` = código).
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
    // Pesquisa de espaço e equipe do disparo retroativo (template com 3 botões de resposta).
    case "nps_retroativo":
      return process.env.TWILIO_NPS_RETRO_TEMPLATE_CONTENT_SID;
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
    // Oferta automática de horários da 1ª avaliação e devolutiva (lib/evaluation-offer.ts).
    case "agendamento_avaliacao":
      return process.env.TWILIO_EVAL_OFFER_TEMPLATE_CONTENT_SID;
    case "lembrete_avaliacao":
      return process.env.TWILIO_EVAL_REMINDER_TEMPLATE_CONTENT_SID;
    case "agendamento_devolutiva":
      return process.env.TWILIO_DEVOLUTIVA_OFFER_TEMPLATE_CONTENT_SID;
    case "lembrete_devolutiva":
      return process.env.TWILIO_DEVOLUTIVA_REMINDER_TEMPLATE_CONTENT_SID;
    case "confirmacao_d1":
      return process.env.TWILIO_EVAL_CONFIRM_TEMPLATE_CONTENT_SID;
    // Convite ao Portal da Família (lib/portal-invite.ts). Só o aviso de acesso, sem cupom: assim a Meta cobra como utility.
    case "convite_portal":
      return process.env.TWILIO_PORTAL_INVITE_TEMPLATE_CONTENT_SID;
    // Régua de cobrança do Asaas (lib/asaas/avisar.ts). Templates UTILITY: emitida, lembrete (d-3) e atraso (d+1).
    case "cobranca_emitida":
      return process.env.TWILIO_COBRANCA_EMITIDA_TEMPLATE_CONTENT_SID;
    case "cobranca_lembrete":
      return process.env.TWILIO_COBRANCA_LEMBRETE_TEMPLATE_CONTENT_SID;
    case "cobranca_atraso":
      return process.env.TWILIO_COBRANCA_ATRASO_TEMPLATE_CONTENT_SID;
    default:
      return undefined;
  }
}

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

interface FindOrCreateConversationParams {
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
  const last8 = lastPhoneDigits8(phone);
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
