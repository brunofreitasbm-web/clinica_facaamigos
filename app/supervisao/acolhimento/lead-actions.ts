"use server";

import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET } from "@/lib/file-access";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { normalizeCpf, parseBrDate, normalizePhone } from "@/lib/document-extraction";
import { startIntakeConversation } from "@/lib/twilio-intake-bot";
import type { Tables } from "@/lib/database.types";
import { archivePatientIfNoAppointments, insertAuditLog, requireSupervisor, type SimpleResult } from "./intake-gate";

type LeadOutcome = { leadId: string; success: boolean; error?: string };
type IntakeLead = Tables<"insurance_intake_leads">;
type ServerClient = Awaited<ReturnType<typeof createClient>>;
type AdminClient = ReturnType<typeof createAdminClient>;

const EDITABLE_LEAD_FIELDS = new Set([
  "patient_full_name",
  "patient_birth_date",
  "patient_cpf",
  "patient_sexo",
  "patient_cid",
  "guardian_full_name",
  "guardian_cpf",
  "guardian_relationship",
  "guardian_email",
  "phone_e164",
  "card_number",
  "plan_name",
  "card_valid_until",
  "guide_number",
  "procedure_code",
  "sessions_authorized",
  "valid_from",
  "valid_to",
  "authorization_password",
]);

/** Edição inline de um campo extraído — usado antes de aprovar/iniciar contato. */
export async function updateIntakeLeadFields(leadId: string, patch: Record<string, string>): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };
  const supabase = await createClient();
  const { data: lead } = await supabase.from("insurance_intake_leads").select("status").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (!["extracted", "failed", "awaiting_documents"].includes(lead.status)) {
    return { success: false, error: "Este acolhimento já avançou no fluxo e não pode mais ser editado aqui." };
  }

  const update: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(patch)) {
    if (!EDITABLE_LEAD_FIELDS.has(key)) continue;
    const value = raw.trim();
    if (key === "patient_cpf" || key === "guardian_cpf") {
      update[key] = value ? normalizeCpf(value) : null;
    } else if (key === "patient_birth_date" || key === "card_valid_until" || key === "valid_from" || key === "valid_to") {
      update[key] = value ? parseBrDate(value) || value : null;
    } else if (key === "phone_e164") {
      update[key] = value ? normalizePhone(value) : null;
    } else if (key === "sessions_authorized") {
      update[key] = value ? Number(value) || null : null;
    } else {
      update[key] = value || null;
    }
  }
  if (Object.keys(update).length === 0) return { success: true };

  update.updated_at = new Date().toISOString();
  // Chaves montadas dinamicamente a partir da whitelist EDITABLE_LEAD_FIELDS
  // acima — o cast só contorna o índice genérico de Record<string,unknown>,
  // não abre campo novo (o whitelist já filtrou tudo antes daqui).
  const { error } = await supabase.from("insurance_intake_leads").update(update as never).eq("id", leadId);
  if (error) return { success: false, error: "Não foi possível salvar as alterações." };

  revalidatePath("/supervisao");
  return { success: true };
}

/** Cria o paciente "interessado" do lead, ou completa só o que falta no duplicado já detectado. */
async function resolveLeadPatient(
  supabase: ServerClient,
  admin: AdminClient,
  lead: IntakeLead,
  userId: string,
): Promise<{ patientId: string } | { error: string }> {
  if (lead.duplicate_patient_id) {
    const patientId = lead.duplicate_patient_id;
    // Paciente já cadastrado (duplicata por CPF/telefone): completa só os
    // campos que a ficha ainda não tem — nunca sobrescreve o que já foi
    // preenchido manualmente.
    const { data: existingPatient } = await supabase.from("patients").select("cpf, sexo, cid").eq("id", patientId).maybeSingle();
    if (existingPatient) {
      const patch: Record<string, unknown> = {};
      if (!existingPatient.cpf && lead.patient_cpf) patch.cpf = lead.patient_cpf;
      if (!existingPatient.sexo && lead.patient_sexo) patch.sexo = lead.patient_sexo;
      if (!existingPatient.cid && lead.patient_cid) patch.cid = lead.patient_cid;
      if (Object.keys(patch).length > 0) await supabase.from("patients").update(patch as never).eq("id", patientId);
    }
    return { patientId };
  }

  const { data: created, error } = await supabase
    .from("patients")
    .insert({
      clinic_id: DEV_CLINIC_ID,
      full_name: lead.patient_full_name!,
      birth_date: lead.patient_birth_date!,
      cpf: lead.patient_cpf,
      sexo: lead.patient_sexo,
      cid: lead.patient_cid,
      status: "interessado",
      entry_source: "acolhimento_plano_saude",
      first_contact_at: new Date().toISOString(),
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !created) return { error: "Não foi possível criar o paciente (CPF já cadastrado?)." };
  // Idempotência: se o resto falhar, uma nova tentativa encontra o paciente já criado.
  await admin.from("insurance_intake_leads").update({ patient_id: created.id }).eq("id", lead.id);
  return { patientId: created.id };
}

/** Acha o responsável pelo telefone do lead (completando o que falta) ou cria um novo como financeiro. */
async function resolveLeadGuardian(supabase: ServerClient, lead: IntakeLead, patientId: string): Promise<{ guardianId: string } | { error: string }> {
  const { data: existingGuardian } = await supabase
    .from("guardians")
    .select("id, cpf, email, relationship")
    .eq("patient_id", patientId)
    .eq("phone", lead.phone_e164!)
    .maybeSingle();

  if (existingGuardian) {
    const patch: Record<string, unknown> = {};
    if (!existingGuardian.cpf && lead.guardian_cpf) patch.cpf = lead.guardian_cpf;
    if (!existingGuardian.email && lead.guardian_email) patch.email = lead.guardian_email;
    if (!existingGuardian.relationship && lead.guardian_relationship) patch.relationship = lead.guardian_relationship;
    if (Object.keys(patch).length > 0) await supabase.from("guardians").update(patch as never).eq("id", existingGuardian.id);
    return { guardianId: existingGuardian.id };
  }

  const { data: createdGuardian, error: guardianError } = await supabase
    .from("guardians")
    .insert({
      patient_id: patientId,
      full_name: lead.guardian_full_name || "Responsável",
      phone: lead.phone_e164!,
      cpf: lead.guardian_cpf,
      email: lead.guardian_email,
      relationship: lead.guardian_relationship,
      is_financial: true,
    })
    .select("id")
    .single();
  if (guardianError || !createdGuardian) return { error: "Paciente criado, mas houve erro ao salvar o responsável." };
  return { guardianId: createdGuardian.id };
}

async function approveOneLead(supabase: ServerClient, admin: AdminClient, leadId: string, userId: string): Promise<LeadOutcome> {
  const { data: lead } = await supabase.from("insurance_intake_leads").select("*").eq("id", leadId).maybeSingle();
  if (!lead) return { leadId, success: false, error: "Acolhimento não encontrado." };
  if (lead.status !== "extracted" && lead.status !== "failed") {
    return { leadId, success: false, error: "Este acolhimento já foi processado." };
  }
  if (!lead.patient_full_name || !lead.patient_birth_date || !lead.phone_e164) {
    return { leadId, success: false, error: "Preencha nome, data de nascimento e telefone antes de aprovar." };
  }

  // Outro lead ativo já usando este telefone? (índice único no banco é a
  // rede de segurança final; esta checagem evita a corrida mais comum e
  // dá uma mensagem legível.)
  const { count: activeCount } = await admin
    .from("insurance_intake_leads")
    .select("id", { count: "exact", head: true })
    .eq("phone_e164", lead.phone_e164)
    .neq("id", leadId)
    .in("status", ["awaiting_documents", "pending_supervisor", "awaiting_slot", "pending_confirmation"]);
  if ((activeCount ?? 0) > 0) {
    return { leadId, success: false, error: "Já existe outro acolhimento em andamento para este telefone." };
  }

  const patient = await resolveLeadPatient(supabase, admin, lead, userId);
  if ("error" in patient) return { leadId, success: false, error: patient.error };

  const guardian = await resolveLeadGuardian(supabase, lead, patient.patientId);
  if ("error" in guardian) return { leadId, success: false, error: guardian.error };

  await admin.from("insurance_intake_leads").update({ patient_id: patient.patientId, guardian_id: guardian.guardianId }).eq("id", leadId);

  const start = await startIntakeConversation(leadId);
  if (!start.success) {
    await admin
      .from("insurance_intake_leads")
      .update({ status: "failed", status_reason: start.error ?? "Falha ao enviar WhatsApp." })
      .eq("id", leadId);
    return { leadId, success: false, error: start.error ?? "Falha ao enviar mensagem via WhatsApp." };
  }

  await admin
    .from("insurance_intake_leads")
    .update({
      status: "awaiting_documents",
      approved_at: new Date().toISOString(),
      approved_by: userId,
      contact_sent_at: new Date().toISOString(),
    })
    .eq("id", leadId);

  await insertAuditLog(admin, [
    { table: "insurance_intake_leads", rowId: leadId, action: "intake_lead_approved", actorId: userId, clinicId: lead.clinic_id, after: { patient_id: patient.patientId } },
    { table: "insurance_intake_leads", rowId: leadId, action: "intake_contact_sent", actorId: userId, clinicId: lead.clinic_id },
  ]);

  return { leadId, success: true };
}

/**
 * Aprova um ou mais leads e inicia o contato via WhatsApp. Cria
 * paciente('interessado')/responsável (ou vincula a um duplicado já
 * detectado), a conversa multicanal, e dispara a 1ª mensagem do bot. Cada
 * lead é tratado de forma independente — falha em um não impede os demais.
 */
export async function approveIntakeLeadsAndStartContact(leadIds: string[]): Promise<{ results: LeadOutcome[] }> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { results: leadIds.map((leadId) => ({ leadId, success: false, error: auth.error })) };

  const supabase = await createClient();
  const admin = createAdminClient();
  const results: LeadOutcome[] = [];

  for (const leadId of leadIds) {
    results.push(await approveOneLead(supabase, admin, leadId, auth.userId));
  }

  revalidatePath("/supervisao");
  return { results };
}

export async function cancelIntakeLead(leadId: string, reason?: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: lead } = await supabase.from("insurance_intake_leads").select("*").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (["scheduled", "cancelled"].includes(lead.status)) {
    return { success: false, error: "Este acolhimento não pode mais ser cancelado." };
  }

  await supabase
    .from("insurance_intake_leads")
    .update({ status: "cancelled", status_reason: reason ?? null, cancelled_at: new Date().toISOString(), cancelled_by: auth.userId })
    .eq("id", leadId);

  if (lead.phone_e164) {
    await admin.from("chatbot_sessions").update({ current_step: "idle" }).eq("phone_number", lead.phone_e164).eq("lead_id", leadId);
  }

  if (lead.patient_id) await archivePatientIfNoAppointments(admin, lead.patient_id);

  // Arquivos ainda não promovidos a `documents` são removidos (LGPD: não
  // reter documento de terceiro de um acolhimento cancelado).
  const { data: files } = await admin.from("insurance_intake_lead_files").select("storage_path, document_id").eq("lead_id", leadId);
  const orphanPaths = (files ?? []).filter((f) => !f.document_id).map((f) => f.storage_path);
  if (orphanPaths.length > 0) {
    await admin.storage.from(DOCUMENTS_BUCKET).remove(orphanPaths);
  }

  await insertAuditLog(admin, {
    table: "insurance_intake_leads",
    rowId: leadId,
    action: "intake_lead_cancelled",
    actorId: auth.userId,
    clinicId: lead.clinic_id,
    after: { reason: reason ?? null },
  });

  revalidatePath("/supervisao");
  return { success: true };
}

export async function retryIntakeLead(leadId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };
  const supabase = await createClient();
  const { data: lead } = await supabase.from("insurance_intake_leads").select("status").eq("id", leadId).maybeSingle();
  if (!lead) return { success: false, error: "Acolhimento não encontrado." };
  if (lead.status !== "failed") return { success: false, error: "Só é possível tentar de novo um acolhimento que falhou." };

  const { error } = await supabase.from("insurance_intake_leads").update({ status: "extracted", status_reason: null }).eq("id", leadId);
  if (error) return { success: false, error: "Não foi possível reiniciar este acolhimento." };

  revalidatePath("/supervisao");
  return { success: true };
}
