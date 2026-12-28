import { createAdminClient } from "@/lib/supabase/admin";
import { buildMessagePreview, findOrCreateConversation, resolvePatientFromPhone } from "@/lib/twilio";
import type { MetaEcho } from "@/lib/whatsapp/meta-pure";

/**
 * Mensagem que a equipe digitou no WhatsApp Business do celular (coexistência): entra no
 * chat como resposta humana e pausa o bot, igual ao envio pela Central de Atendimento.
 */
export async function recordPhoneEcho(echo: MetaEcho): Promise<void> {
  const supabase = createAdminClient();
  const patient = await resolvePatientFromPhone(echo.phone);
  const conversation = await findOrCreateConversation({
    phoneNumber: echo.phone,
    patientId: patient?.patientId ?? null,
    guardianId: patient?.guardianId,
  });

  const { error } = await supabase.from("messages").insert({
    patient_id: conversation.patient_id,
    guardian_id: conversation.guardian_id,
    conversation_id: conversation.id,
    sender_type: "agent",
    channel: "whatsapp",
    direction: "outbound",
    body: echo.body,
    media_url: echo.mediaUrl,
    sent_at: echo.sentAt,
    twilio_sid: echo.messageId,
    delivery_status: "sent",
  });
  // 23505: a Meta reenviou um eco já gravado. Segue: a tentativa anterior pode ter parado antes de pausar o bot.
  if (error && error.code !== "23505") throw error;

  const { error: updateError } = await supabase
    .from("twilio_conversations")
    .update({
      last_message_at: echo.sentAt,
      last_message_preview: buildMessagePreview(echo.body, Boolean(echo.mediaUrl)),
      status: "open",
      escalation_reason: null,
      is_bot_active: false,
    })
    .eq("id", conversation.id);
  if (updateError) throw updateError;
}
