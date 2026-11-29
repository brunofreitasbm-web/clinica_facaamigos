"use server";

import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runLaudoExtraction } from "@/lib/laudo-extraction";
import { insertAuditLog, requireSupervisor, type SimpleResult, type UrlResult } from "./intake-gate";

/** Aprova/rejeita um arquivo específico recebido do responsável; classifica o tipo (Laudo/Guia/Outro). */
export async function reviewIntakeLeadFile(fileId: string, patch: { kind?: "laudo" | "guia" | "carteirinha" | "outro"; decision?: "approved" | "rejected" }): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const update: Record<string, unknown> = {};
  if (patch.kind) update.kind = patch.kind;
  if (patch.decision) {
    update.review_status = patch.decision;
    update.reviewed_at = new Date().toISOString();
    update.reviewed_by = auth.userId;
  }
  if (Object.keys(update).length === 0) return { success: true };

  const { error } = await supabase.from("insurance_intake_lead_files").update(update as never).eq("id", fileId);
  if (error) return { success: false, error: "Não foi possível salvar a classificação do arquivo." };

  revalidatePath("/supervisao");
  return { success: true };
}

/**
 * Roda de novo o agente de leitura do laudo/guia sobre um arquivo já salvo
 * — usado quando a 1ª extração falhou (extraction_status='failed') ou o
 * supervisor quer uma nova leitura depois de reclassificar o `kind` do
 * arquivo. A extração automática já roda assim que o arquivo chega pelo
 * WhatsApp (lib/twilio-intake-bot.ts); este botão é só o caminho manual.
 */
export async function reprocessLaudoExtraction(fileId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  await runLaudoExtraction(fileId);
  revalidatePath("/supervisao");
  return { success: true };
}

export async function getIntakeFileUrl(fileId: string): Promise<UrlResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const { data: file } = await supabase
    .from("insurance_intake_lead_files")
    .select("id, storage_path, lead_id, insurance_intake_leads(clinic_id)")
    .eq("id", fileId)
    .maybeSingle();
  if (!file) return { success: false, error: "Arquivo não encontrado." };

  const admin = createAdminClient();
  const { data: signed, error } = await admin.storage.from(DOCUMENTS_BUCKET).createSignedUrl(file.storage_path, SIGNED_URL_TTL_SECONDS);
  if (error || !signed) return { success: false, error: "Não foi possível gerar o link do arquivo." };

  const leadRef = Array.isArray(file.insurance_intake_leads) ? file.insurance_intake_leads[0] : file.insurance_intake_leads;
  await insertAuditLog(admin, {
    table: "insurance_intake_lead_files",
    rowId: file.id,
    action: "download",
    actorId: auth.userId,
    clinicId: leadRef?.clinic_id ?? null,
  });

  return { success: true, url: signed.signedUrl };
}
