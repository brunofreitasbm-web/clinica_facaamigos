import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET } from "@/lib/file-access";
import { randomUUID } from "node:crypto";
import type { createClient } from "@/lib/supabase/server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { parseIntakeProfile, type IntakeExtractionProfile } from "@/lib/insurance-intake-profile";
import { promoteToPatient } from "@/lib/patient-stage";
import type { Tables } from "@/lib/database.types";

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type AdminClient = ReturnType<typeof createAdminClient>;
type IntakeLead = Tables<"insurance_intake_leads">;
export type LeadFile = Pick<Tables<"insurance_intake_lead_files">, "id" | "storage_path" | "mime_type" | "kind" | "review_status" | "document_id">;

const CATEGORY_BY_FILE_KIND: Record<string, string> = { guia: "autorizacao", laudo: "laudo", carteirinha: "carteirinha" };

/** Copia os arquivos aprovados do lead para o prontuário (`documents`); falhas viram avisos, não interrompem. */
export async function promoteApprovedFiles(
  supabase: ServerClient,
  admin: AdminClient,
  lead: IntakeLead,
  approvedFiles: LeadFile[],
  userId: string,
  warnings: string[],
): Promise<void> {
  for (const file of approvedFiles) {
    const category = CATEGORY_BY_FILE_KIND[file.kind ?? ""] ?? "outro";
    const documentId = randomUUID();
    const fileName = file.storage_path.split("/").pop() ?? "arquivo";
    const destPath = `${lead.patient_id}/${documentId}/${fileName}`;

    const { error: copyError } = await admin.storage.from(DOCUMENTS_BUCKET).copy(file.storage_path, destPath);
    if (copyError) {
      warnings.push("Não foi possível anexar um dos arquivos recebidos pelo WhatsApp.");
      continue;
    }

    const { error: insertError } = await supabase.from("documents").insert({
      id: documentId,
      patient_id: lead.patient_id!,
      category,
      storage_path: destPath,
      uploaded_by: userId,
      shared_with_family: false,
      reviewed_at: new Date().toISOString(),
      reviewed_by: userId,
      note: "Enviado por WhatsApp — acolhimento oriundo de plano de saúde",
    });
    if (insertError) {
      await admin.storage.from(DOCUMENTS_BUCKET).remove([destPath]);
      warnings.push("Não foi possível salvar um dos arquivos no prontuário.");
      continue;
    }
    await admin.from("insurance_intake_lead_files").update({ document_id: documentId }).eq("id", file.id);
  }
}

async function upsertPatientInsurance(supabase: ServerClient, lead: IntakeLead): Promise<string | null> {
  const { data: existingInsurance } = await supabase
    .from("patient_insurance")
    .select("id")
    .eq("patient_id", lead.patient_id!)
    .eq("insurer_id", lead.insurer_id!)
    .maybeSingle();

  if (!existingInsurance?.id) {
    const { data: created, error } = await supabase
      .from("patient_insurance")
      .insert({
        patient_id: lead.patient_id!,
        insurer_id: lead.insurer_id!,
        card_number: lead.card_number,
        plan_name: lead.plan_name,
        card_valid_until: lead.card_valid_until,
        is_private: false,
      })
      .select("id")
      .single();
    return !error && created ? created.id : null;
  }

  await supabase
    .from("patient_insurance")
    .update({
      ...(lead.card_number ? { card_number: lead.card_number } : {}),
      ...(lead.plan_name ? { plan_name: lead.plan_name } : {}),
      ...(lead.card_valid_until ? { card_valid_until: lead.card_valid_until } : {}),
    })
    .eq("id", existingInsurance.id);
  return existingInsurance.id;
}

/** Registra a guia de autorização do lead, se ele trouxe procedimento, sessões e vigência; senão avisa. */
async function registerAuthorization(
  supabase: ServerClient,
  admin: AdminClient,
  lead: IntakeLead,
  patientInsuranceId: string,
  files: LeadFile[] | null,
  warnings: string[],
): Promise<void> {
  const { data: insurer } = await admin.from("insurers").select("intake_extraction_profile").eq("id", lead.insurer_id!).maybeSingle();
  const profile: IntakeExtractionProfile | undefined = insurer ? parseIntakeProfile(insurer.intake_extraction_profile) : undefined;
  const procedureCode = lead.procedure_code || profile?.procedure_code_default || null;

  const sessionsAuthorized = lead.sessions_authorized ?? 0;
  if (!(procedureCode && sessionsAuthorized > 0 && lead.valid_from && lead.valid_to)) {
    warnings.push("Guia não cadastrada automaticamente: faltou procedimento, sessões autorizadas ou vigência — cadastre manualmente se necessário.");
    await supabase.from("insurance_intake_leads").update({ patient_insurance_id: patientInsuranceId }).eq("id", lead.id);
    return;
  }

  const guiaFile = files?.find((f) => f.kind === "guia" && f.document_id);
  const { data: authRow, error: authError } = await supabase
    .from("authorizations")
    .insert({
      patient_insurance_id: patientInsuranceId,
      guide_number: lead.guide_number,
      procedure_code: procedureCode,
      sessions_authorized: sessionsAuthorized,
      valid_from: lead.valid_from,
      valid_to: lead.valid_to,
      status: "ativa",
      requested_at: new Date().toISOString(),
      document_id: guiaFile?.document_id ?? null,
      authorization_password: lead.authorization_password,
    })
    .select("id")
    .single();
  if (authError || !authRow) {
    warnings.push("Plano de saúde vinculado, mas não foi possível registrar a guia de autorização.");
    return;
  }
  await supabase.from("insurance_intake_leads").update({ patient_insurance_id: patientInsuranceId, authorization_id: authRow.id }).eq("id", lead.id);
  await promoteToPatient(supabase, lead.patient_id!);
}

/** Vincula o convênio do lead ao paciente e, se der, cadastra a guia; `files` é a lista lida antes da promoção. */
export async function linkInsuranceAndAuthorization(
  supabase: ServerClient,
  admin: AdminClient,
  lead: IntakeLead,
  files: LeadFile[] | null,
  warnings: string[],
): Promise<void> {
  if (!lead.insurer_id) return;
  const patientInsuranceId = await upsertPatientInsurance(supabase, lead);
  if (patientInsuranceId) await registerAuthorization(supabase, admin, lead, patientInsuranceId, files, warnings);
}
