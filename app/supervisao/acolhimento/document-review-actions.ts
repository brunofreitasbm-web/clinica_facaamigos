"use server";

import { lockOn } from "@/lib/locks-server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushIntakeUpdate, setIntakeAwaitingSlot } from "@/lib/twilio-intake-bot";
import { REJECT_REASON_LABEL, isRejectReasonCode } from "@/lib/intake-reject-reasons";
import { formatSlotList, insertAuditLog, requireSupervisor, type SimpleResult } from "./intake-gate";
import { buildOfferedSlots, type IntakeOfferKind, type OfferedSlotRow } from "./offered-slots";
import { linkInsuranceAndAuthorization, promoteApprovedFiles } from "./lead-documents";

const NO_SLOTS_ERROR: Record<IntakeOfferKind, string> = {
  treino_aba: "Sem vaga nas turmas de Treino ABA nos próximos dias — abra uma turma ou libere vaga antes de enviar.",
  avaliacao: "Sem horários livres para avaliação nos próximos dias — libere agenda de um avaliador ou uma sala de avaliação.",
};

function buildDocumentsApprovedMessage(offerKind: IntakeOfferKind, patientName: string | null, slots: OfferedSlotRow[]): string {
  const slotListText = formatSlotList(slots);
  return offerKind === "treino_aba"
    ? `✅ *Documentos aprovados!*\n\n` +
        `Os documentos de *${patientName}* foram conferidos pela nossa equipe. O *Treino ABA* acontece em bloco de *2 horas* (3 sessões de 40min), em turma. Escolha o horário respondendo com o *número*:\n\n${slotListText}\n\n` +
        "Responda apenas com o número escolhido."
    : `✅ *Documentos aprovados!*\n\n` +
        `Os documentos de *${patientName}* foram conferidos pela nossa equipe. Escolha o horário da avaliação respondendo com o *número*:\n\n${slotListText}\n\n` +
        "Responda apenas com o número escolhido.";
}

/**
 * Aprova os documentos do lead: promove os arquivos aprovados para
 * `documents`, cria/atualiza convênio e guia de autorização do paciente, e
 * envia os horários vagos por WhatsApp. Nenhum agendamento é criado aqui —
 * isso só acontece quando o responsável escolhe um horário (RPC
 * book_intake_lead_slot_atomic, disparada pelo bot).
 */
export async function approveIntakeLeadDocuments(
  leadId: string,
  therapistId: string,
  roomId: string,
  offerKind: IntakeOfferKind = "avaliacao",
): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };
  // No Treino ABA a sala vem da turma escolhida pela família, não daqui —
  // só o terapeuta responsável pelo bloco continua sendo escolha do supervisor.
  // Na 1ª avaliação nada disso vem do cliente: o sistema aloca avaliador e sala.
  if (offerKind === "treino_aba" && !therapistId) return { success: false, error: "Selecione o terapeuta." };

  const supabase = await createClient();
  const admin = createAdminClient();

  const { data: lead } = await supabase.from("insurance_intake_leads").select("*").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (lead.status !== "pending_supervisor") return { success: false, error: "Este acolhimento não está aguardando validação de documentos." };
  if (!lead.patient_id) return { success: false, error: "Acolhimento sem paciente vinculado." };

  const { data: files } = await admin
    .from("insurance_intake_lead_files")
    .select("id, storage_path, mime_type, kind, review_status, document_id")
    .eq("lead_id", leadId);
  const approvedFiles = (files ?? []).filter((f) => f.review_status === "approved" && !f.document_id);
  if (approvedFiles.length === 0 && (await lockOn(supabase, "documento_acolhimento"))) {
    return { success: false, error: "Aprove ao menos um arquivo (Laudo ou Guia) antes de continuar." };
  }

  const warnings: string[] = [];
  await promoteApprovedFiles(supabase, admin, lead, approvedFiles, auth.userId, warnings);
  await linkInsuranceAndAuthorization(supabase, admin, lead, files, warnings);

  const offeredSlots = await buildOfferedSlots(admin, { kind: offerKind, clinicId: lead.clinic_id, therapistId, roomId });
  if (offeredSlots.length === 0) return { success: false, error: NO_SLOTS_ERROR[offerKind] };

  // Aviso (não bloqueio): o bloco de 2h consome 3 sessões somadas das guias
  // ABA no fechamento; se a guia recém-cadastrada não for de um dos
  // procedimentos do bolso, a sessão é agendada mas não fecha depois.
  if (offerKind === "treino_aba") {
    const { data: balance } = await admin.rpc("aba_training_balance", { p_patient_id: lead.patient_id });
    const blocks = Array.isArray(balance) ? (balance[0]?.blocks_available ?? 0) : 0;
    if (blocks < 1) {
      warnings.push("Paciente ainda sem saldo nas guias ABA para um bloco de 2h — confira as guias antes da sessão acontecer.");
    }
  }

  await setIntakeAwaitingSlot(leadId, lead.phone_e164!, offeredSlots);

  const pushResult = await pushIntakeUpdate(leadId, buildDocumentsApprovedMessage(offerKind, lead.patient_full_name, offeredSlots));
  if (!pushResult.success) warnings.push("Documentos aprovados, mas não foi possível enviar a lista de horários por WhatsApp agora.");

  await supabase
    .from("insurance_intake_leads")
    .update({
      status: "awaiting_slot",
      offered_slots: offeredSlots,
      slots_sent_at: new Date().toISOString(),
      docs_reviewed_at: new Date().toISOString(),
      docs_reviewed_by: auth.userId,
    })
    .eq("id", leadId);

  await insertAuditLog(admin, { table: "insurance_intake_leads", rowId: leadId, action: "intake_docs_approved", actorId: auth.userId, clinicId: lead.clinic_id, after: { warnings } });

  revalidatePath("/supervisao");
  return warnings.length > 0 ? { success: false, error: warnings.join(" ") } : { success: true };
}

export async function rejectIntakeLeadDocuments(leadId: string, reasonCode: string, detail?: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: lead } = await supabase.from("insurance_intake_leads").select("*").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (lead.status !== "pending_supervisor") return { success: false, error: "Este acolhimento não está aguardando validação de documentos." };

  await admin
    .from("insurance_intake_lead_files")
    .update({ review_status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: auth.userId })
    .eq("lead_id", leadId)
    .eq("review_status", "pending");

  await admin
    .from("chatbot_sessions")
    .update({ current_step: "intake_awaiting_documents", updated_at: new Date().toISOString() })
    .eq("phone_number", lead.phone_e164 ?? "")
    .eq("lead_id", leadId);

  await supabase
    .from("insurance_intake_leads")
    .update({
      status: "awaiting_documents",
      rejection_count: (lead.rejection_count ?? 0) + 1,
      docs_reviewed_at: new Date().toISOString(),
      docs_reviewed_by: auth.userId,
    })
    .eq("id", leadId);

  const reasonText = REJECT_REASON_LABEL[isRejectReasonCode(reasonCode) ? reasonCode : "outro"];
  // Observação livre da Supervisão (ex.: "falta o verso da carteirinha") vai junto do motivo padrão.
  const extra = detail?.trim().slice(0, 300);
  const pushResult = await pushIntakeUpdate(
    leadId,
    `Olá! Sobre os documentos de *${lead.patient_full_name ?? "seu(sua) filho(a)"}*: ${reasonText}.${extra ? ` ${extra}` : ""} Pode enviar novamente por aqui? 🙏`,
  );

  await insertAuditLog(admin, { table: "insurance_intake_leads", rowId: leadId, action: "intake_docs_rejected", actorId: auth.userId, clinicId: lead.clinic_id, after: { reason: reasonCode } });

  revalidatePath("/supervisao");
  return pushResult.success ? { success: true } : { success: false, error: "Rejeição registrada, mas não foi possível avisar por WhatsApp agora." };
}
