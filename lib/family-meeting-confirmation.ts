import { createAdminClient } from "@/lib/supabase/admin";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { formatE164Phone, type SendMessageResult } from "@/lib/twilio";
import { sendWhatsApp, getWhatsAppTemplateForCategory } from "@/lib/whatsapp";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { CLINIC_NAME } from "@/lib/clinic-identity";

export interface FamilyMeetingNotificationParams {
  patientId: string;
  supervisorId: string;
  date: string;
  time: string;
  /** Quando true, ajusta a mensagem para deixar claro que a data foi alterada (remarcação), não uma marcação nova. */
  isReschedule?: boolean;
}

/** Espelha buildEvaluationConfirmationMessage (lib/evaluation-confirmation.ts), mas pra reunião com responsável de paciente já em acompanhamento — não é uma 1ª avaliação. */
export function buildFamilyMeetingConfirmationMessage(params: {
  patientName: string;
  formattedDate: string;
  isReschedule?: boolean;
}): string {
  const intro = params.isReschedule
    ? `Olá! 💙 A data da reunião sobre o acompanhamento de *${params.patientName}* foi *alterada*. Confira o novo horário abaixo!`
    : `Olá! 💙 Marcamos uma reunião para conversar sobre o acompanhamento de *${params.patientName}*.`;

  return (
    `🗓️ *Reunião ${params.isReschedule ? "Remarcada" : "Agendada"} - ${CLINIC_NAME}*\n\n` +
    `${intro}\n\n` +
    `📅 *Data e Horário:* ${params.formattedDate}\n\n` +
    `Qualquer dúvida ou imprevisto, é só nos chamar por aqui. Até breve! 🧩✨`
  );
}

/**
 * Envia confirmação via Twilio WhatsApp quando uma reunião com o responsável
 * é marcada pela Supervisão a partir de um chamado na Caixa de entrada (ver
 * bookFamilyMeetingAction em app/supervisao/family-meeting-actions.ts).
 */
export async function sendFamilyMeetingConfirmationNotification(
  params: FamilyMeetingNotificationParams,
): Promise<SendMessageResult | null> {
  try {
    const admin = createAdminClient();

    const [{ data: patient }, { data: guardians }] = await Promise.all([
      admin.from("patients").select("full_name").eq("id", params.patientId).maybeSingle(),
      admin.from("guardians").select("phone, is_financial").eq("patient_id", params.patientId),
    ]);

    const patientName = patient?.full_name ?? "Paciente";
    const guardian = pickFinancialOrFirst(guardians);
    const formattedPhone = formatE164Phone(guardian?.phone ?? "");
    if (!formattedPhone) {
      console.log("[Twilio Family Meeting Notification] Telefone de contato não encontrado.");
      return null;
    }

    const isoDateTimeStr = `${params.date}T${params.time}:00`;
    const formattedDate = new Date(isoDateTimeStr).toLocaleString("pt-BR", {
      timeZone: CLINIC_TIMEZONE,
      dateStyle: "full",
      timeStyle: "short",
    });

    const message = buildFamilyMeetingConfirmationMessage({
      patientName,
      formattedDate,
      isReschedule: params.isReschedule,
    });

    const contentSid = getWhatsAppTemplateForCategory("reuniao_responsavel");
    return await sendWhatsApp({
      to: formattedPhone,
      message,
      ...(contentSid
        ? {
            contentSid,
            contentVariables: {
              "1": "Responsável",
              "2": patientName,
              "3": formattedDate,
            },
          }
        : {}),
    });
  } catch (error) {
    console.error("[Twilio Family Meeting Notification Error]:", error);
    return null;
  }
}
