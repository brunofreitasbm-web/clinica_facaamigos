"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildMessagePreview } from "@/lib/twilio";
import { sendWhatsApp, getWhatsAppTemplateForCategory, isWhatsAppWindowClosedError } from "@/lib/whatsapp";
import { shouldDiscardSession } from "@/lib/menu-reset-pure";
import { isWindowClosed } from "@/lib/whatsapp-window-pure";
import { insertMessageRow } from "@/lib/messages-insert";

export async function sendManualMessage(conversationId: string, body: string) {
  const trimmed = body.trim();
  if (!trimmed) return { success: false as const, error: "Mensagem vazia." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: conversation, error: convError } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number, patient_id, guardian_id")
    .eq("id", conversationId)
    .maybeSingle();

  if (convError || !conversation) {
    return { success: false as const, error: "Conversa não encontrada." };
  }

  const sendResult = await sendWhatsApp({ to: conversation.phone_number, message: trimmed });

  // Detecta se a falha é por conta/perfil KYC pendente na Twilio ou por bloqueio de janela 24h da Meta (Erro 63016)
  const isKycOrAccountPending =
    !sendResult.success &&
    Boolean(
      sendResult.error &&
        (sendResult.error.includes("20003") ||
          sendResult.error.includes("compliance profile") ||
          sendResult.error.includes("Trust Hub") ||
          sendResult.error.includes("não está configurado")),
    );

  const deliveryStatus = sendResult.success
    ? "sent"
    : isKycOrAccountPending
      ? "simulated_dev"
      : "failed";

  const { error: insertError } = await insertMessageRow(supabase, {
    patient_id: conversation.patient_id,
    guardian_id: conversation.guardian_id,
    conversation_id: conversation.id,
    sender_type: "agent",
    channel: "whatsapp",
    direction: "outbound",
    body: trimmed,
    sent_at: new Date().toISOString(),
    twilio_sid: sendResult.messageId ?? null,
    delivery_status: deliveryStatus,
    sent_by: user?.id ?? null,
  });

  if (insertError) {
    return { success: false as const, error: insertError.message };
  }

  if (isKycOrAccountPending) {
    await supabase
      .from("twilio_conversations")
      .update({
        last_message_at: new Date().toISOString(),
        status: "open",
        escalation_reason: null,
        is_bot_active: false,
      })
      .eq("id", conversationId);

    revalidatePath("/recepcao/atendimento");
    return {
      success: true as const,
      warning:
        "Mensagem registrada no histórico local (O envio externo requer a validação de perfil KYC no Console da Twilio).",
    };
  }

  if (!sendResult.success) {
    // Erro 63016/63024: mensagem livre bloqueada por estar fora da janela
    // de 24h de serviço do WhatsApp — só um template aprovado reabre a
    // conversa (ver sendTemplateMessage). Sem essa distinção a recepção via
    // só "Falha ao enviar" e não sabia que precisava de um template.
    if (isWhatsAppWindowClosedError(sendResult.errorCode)) {
      return {
        success: false as const,
        error: "Essa conversa está fora da janela de 24h do WhatsApp — envie um modelo aprovado para reabri-la.",
        windowClosed: true as const,
      };
    }
    return {
      success: false as const,
      error: sendResult.error || "Falha ao enviar mensagem pelo Twilio WhatsApp.",
    };
  }

  // Um humano respondeu: a conversa sai da fila de escalação do bot e a IA
  // para de responder a partir daqui, sem precisar de um clique separado no
  // toggle "Humano no controle".
  await supabase
    .from("twilio_conversations")
    .update({
      last_message_at: new Date().toISOString(),
      last_message_preview: buildMessagePreview(trimmed),
      status: "open",
      escalation_reason: null,
      is_bot_active: false,
    })
    .eq("id", conversationId);

  revalidatePath("/recepcao/atendimento");
  return { success: true as const };
}

/**
 * Envia um modelo (Content API) aprovado pela Meta pra reabrir uma conversa
 * fora da janela de 24h — mesma categoria/ContentSid usados pelos bots
 * (getWhatsAppTemplateForCategory, lib/twilio.ts), agora também disponíveis
 * pra recepção mandar manualmente. `variables` preenche o template
 * (contentVariables da Content API); `previewText` é só o que fica salvo em
 * messages.body pra o histórico ficar legível.
 */
export async function sendTemplateMessage(
  conversationId: string,
  category: string,
  previewText: string,
  variables: Record<string, string> = {},
) {
  const contentSid = getWhatsAppTemplateForCategory(category);
  if (!contentSid) {
    return { success: false as const, error: "Nenhum modelo aprovado configurado para esta categoria." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: conversation, error: convError } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number, patient_id, guardian_id")
    .eq("id", conversationId)
    .maybeSingle();

  if (convError || !conversation) {
    return { success: false as const, error: "Conversa não encontrada." };
  }

  const sendResult = await sendWhatsApp({
    to: conversation.phone_number,
    message: previewText,
    contentSid,
    contentVariables: variables,
  });

  const { error: insertError } = await insertMessageRow(supabase, {
    patient_id: conversation.patient_id,
    guardian_id: conversation.guardian_id,
    conversation_id: conversation.id,
    sender_type: "agent",
    channel: "whatsapp",
    direction: "outbound",
    body: previewText,
    sent_at: new Date().toISOString(),
    twilio_sid: sendResult.messageId ?? null,
    delivery_status: sendResult.success ? "sent" : "failed",
    template_key: category,
    sent_by: user?.id ?? null,
  });

  if (insertError) {
    return { success: false as const, error: insertError.message };
  }

  if (!sendResult.success) {
    return { success: false as const, error: sendResult.error || "Falha ao enviar o modelo pelo Twilio." };
  }

  await supabase
    .from("twilio_conversations")
    .update({
      last_message_at: new Date().toISOString(),
      last_message_preview: buildMessagePreview(previewText),
      status: "open",
      escalation_reason: null,
      is_bot_active: false,
    })
    .eq("id", conversationId);

  revalidatePath("/recepcao/atendimento");
  return { success: true as const };
}

/**
 * Recepção manda o MENU INICIAL como se fosse o bot (lead que dispara várias
 * perguntas e o bot perde o fio). A mensagem é gravada como `bot` e o bot é
 * reativado: com `is_bot_active=false` o webhook ignora a escolha do lead no menu.
 * Uma sessão de fluxo esquecida (AGENDAR, anamnese...) é descartada, senão ela
 * capturaria a resposta antes do menu; sessões da equipe/oferta são preservadas.
 */
export async function sendMenuToLead(conversationId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: "Sessão expirada." };

  const { data: conversation } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number, last_inbound_at")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversation) return { success: false as const, error: "Conversa não encontrada." };

  // Fora da janela de 24h o menu (texto livre) não é entregue, mas o envio era gravado
  // como "sent" e o bot era religado mesmo assim. Barra aqui, no servidor, e não só no botão.
  if (isWindowClosed(conversation.last_inbound_at, Date.now())) {
    return {
      success: false as const,
      error: "Essa conversa está fora da janela de 24h do WhatsApp — envie um modelo aprovado para reabri-la.",
    };
  }

  const { sendMainMenuNow } = await import("@/lib/welcome-menu");
  const result = await sendMainMenuNow({
    phone: conversation.phone_number,
    conversationId: conversation.id,
    sentBy: user.id,
  });
  if (!result.success) {
    if (isWhatsAppWindowClosedError(result.errorCode)) {
      return {
        success: false as const,
        error: "Essa conversa está fora da janela de 24h do WhatsApp — envie um modelo aprovado para reabri-la.",
      };
    }
    return { success: false as const, error: result.error };
  }

  const admin = createAdminClient();
  const { data: session } = await admin
    .from("chatbot_sessions")
    .select("current_step, flow")
    .eq("phone_number", conversation.phone_number)
    .maybeSingle();
  if (shouldDiscardSession(session)) {
    await admin
      .from("chatbot_sessions")
      .update({ current_step: "idle", flow: null, lead_id: null, collected_data: {}, updated_at: new Date().toISOString() })
      .eq("phone_number", conversation.phone_number);
  }

  await supabase
    .from("twilio_conversations")
    .update({ is_bot_active: true, status: "open", escalation_reason: null, assigned_to: null })
    .eq("id", conversationId);

  revalidatePath("/recepcao/atendimento");
  return { success: true as const };
}
