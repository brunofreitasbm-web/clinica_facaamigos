"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { pushIntakeUpdate, setIntakeAwaitingSlot } from "@/lib/twilio-intake-bot";
import { formatSlotList, insertAuditLog, requireSupervisor, type SimpleResult } from "./intake-gate";
import { buildOfferedSlots, type IntakeOfferKind } from "./offered-slots";

/** Reenvia por WhatsApp a lista de horários já oferecida (responsável perdeu a mensagem, ou pediu de novo). */
export async function resendIntakeSlots(leadId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };
  const supabase = await createClient();
  const { data: lead } = await supabase.from("insurance_intake_leads").select("status, offered_slots, patient_full_name").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (lead.status !== "awaiting_slot" || !lead.offered_slots) {
    return { success: false, error: "Este acolhimento não está aguardando escolha de horário." };
  }

  const slots = lead.offered_slots as { index: number; label: string; aba_class_id?: string | null }[];
  const slotListText = formatSlotList(slots);
  // Reenvia a oferta já gravada no lead — só muda o rótulo do que está sendo
  // oferecido (avaliação de 50min ou bloco de 2h de Treino ABA).
  const whatLabel = slots.some((s) => s.aba_class_id) ? "o Treino ABA (bloco de 2h)" : "a avaliação";
  const result = await pushIntakeUpdate(
    leadId,
    `Lembrando: os horários disponíveis para ${whatLabel} de *${lead.patient_full_name ?? "seu(sua) filho(a)"}* são:\n\n${slotListText}\n\nResponda apenas com o número escolhido.`,
  );
  if (!result.success) return { success: false, error: "Não foi possível reenviar a mensagem agora." };
  return { success: true };
}

/**
 * Supervisor confirma o horário que a família reservou (lead em
 * 'pending_confirmation'): a RPC só troca o status pra 'scheduled' — o
 * appointment já existe desde a reserva (book_intake_lead_slot_atomic) —
 * e aqui disparamos a mensagem final de confirmação por WhatsApp.
 */
export async function confirmIntakeLeadAppointment(leadId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: lead } = await supabase
    .from("insurance_intake_leads")
    .select("id, clinic_id, patient_id, patient_full_name, appointment_id")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };

  const { data: rpcResult, error: rpcErr } = await admin.rpc("confirm_intake_lead_appointment", {
    p_lead_id: leadId,
    p_confirmed_by: auth.userId,
  });
  const resObj = rpcResult as { success?: boolean; error?: string } | null;
  if (rpcErr || !resObj?.success) {
    return { success: false, error: resObj?.error ?? rpcErr?.message ?? "Erro ao confirmar agendamento." };
  }

  const { data: appt } = lead.appointment_id
    ? await admin.from("appointments").select("starts_at").eq("id", lead.appointment_id).maybeSingle()
    : { data: null };
  const formattedDate = appt?.starts_at
    ? new Date(appt.starts_at).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE, dateStyle: "full", timeStyle: "short" })
    : null;

  const messageText =
    `✅ *AVALIAÇÃO CONFIRMADA!*\n\n` +
    `👤 *Paciente:* ${lead.patient_full_name ?? "—"}\n` +
    (formattedDate ? `📅 *Data e horário:* ${formattedDate}\n\n` : "\n") +
    "Traga os documentos originais no dia. Qualquer dúvida, é só responder por aqui. Até breve!";

  const pushResult = await pushIntakeUpdate(leadId, messageText);

  await insertAuditLog(admin, { table: "insurance_intake_leads", rowId: leadId, action: "intake_appointment_confirmed", actorId: auth.userId, clinicId: lead.clinic_id, after: {} });

  revalidatePath("/supervisao");
  return pushResult.success ? { success: true } : { success: false, error: "Agendamento confirmado, mas não foi possível avisar por WhatsApp agora." };
}

/**
 * Supervisor recusa o horário que a família reservou: cancela o
 * appointment (RPC), recalcula até 3 novas opções pro mesmo
 * terapeuta/sala e reenvia a lista — mesmo texto/formato da primeira
 * oferta em approveIntakeLeadDocuments.
 */
export async function rejectIntakeLeadAppointment(leadId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: lead } = await supabase
    .from("insurance_intake_leads")
    .select("id, clinic_id, patient_full_name, phone_e164, appointment_id")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (!lead.appointment_id) return { success: false, error: "Este acolhimento não tem agendamento reservado." };

  const { data: appt } = await admin
    .from("appointments")
    .select("therapist_id, room_id, aba_class_id")
    .eq("id", lead.appointment_id)
    .maybeSingle();
  if (!appt) return { success: false, error: "Agendamento reservado não encontrado." };

  const { data: rpcResult, error: rpcErr } = await admin.rpc("reject_intake_lead_appointment", {
    p_lead_id: leadId,
    p_rejected_by: auth.userId,
  });
  const resObj = rpcResult as { success?: boolean; error?: string } | null;
  if (rpcErr || !resObj?.success) {
    return { success: false, error: resObj?.error ?? rpcErr?.message ?? "Erro ao recusar agendamento." };
  }

  // A reoferta segue o mesmo tipo do agendamento recusado: bloco de turma
  // se a sessão era Treino ABA, sessão de 50min caso contrário.
  const rejectedKind: IntakeOfferKind = appt.aba_class_id ? "treino_aba" : "avaliacao";
  const offeredSlots = await buildOfferedSlots(admin, {
    kind: rejectedKind,
    clinicId: lead.clinic_id,
    therapistId: appt.therapist_id,
    roomId: appt.room_id,
  });

  await insertAuditLog(admin, {
    table: "insurance_intake_leads",
    rowId: leadId,
    action: "intake_appointment_rejected",
    actorId: auth.userId,
    clinicId: lead.clinic_id,
    after: { new_slots_found: offeredSlots.length, offer_kind: rejectedKind },
  });
  revalidatePath("/supervisao");

  if (offeredSlots.length === 0) {
    return {
      success: false,
      error:
        rejectedKind === "treino_aba"
          ? "Agendamento recusado, mas não há mais vaga nas turmas de Treino ABA — contate a família manualmente."
          : "Agendamento recusado, mas não há mais horários livres para esse terapeuta/sala — contate a família manualmente.",
    };
  }

  await setIntakeAwaitingSlot(leadId, lead.phone_e164!, offeredSlots);
  await admin
    .from("insurance_intake_leads")
    .update({ offered_slots: offeredSlots, slots_sent_at: new Date().toISOString() })
    .eq("id", leadId);

  const messageText =
    `Precisamos reagendar o horário ${rejectedKind === "treino_aba" ? "do Treino ABA (bloco de 2h)" : "da avaliação"} de *${lead.patient_full_name ?? "seu(sua) filho(a)"}*. Seguem novas opções:\n\n${formatSlotList(offeredSlots)}\n\n` +
    "Responda apenas com o número escolhido.";
  const pushResult = await pushIntakeUpdate(leadId, messageText);

  return pushResult.success ? { success: true } : { success: false, error: "Reagendamento processado, mas não foi possível enviar as novas opções por WhatsApp agora." };
}
