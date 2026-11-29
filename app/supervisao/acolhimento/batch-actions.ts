"use server";

import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeFileName } from "@/lib/file-name";
import { sniffAllowed } from "@/lib/upload-bytes";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { claimAndProcessIntakeBatches, ingestPreExtractedIntakeBatch } from "@/lib/insurance-intake-process";
import { parsePythonIntakeRecords, mapPythonRecordsToIntakeExtraction } from "@/lib/insurance-intake-python-import";
import { archivePatientIfNoAppointments, insertAuditLog, requireSupervisor, type SimpleResult, type UrlResult } from "./intake-gate";

const MAX_FILE_BYTES = 25 * 1024 * 1024;

type BatchUploadResult = { success: true; batchId: string } | { success: false; error: string };

function readInsurerId(formData: FormData): string | null {
  const insurerIdRaw = String(formData.get("insurer_id") ?? "").trim();
  return insurerIdRaw && insurerIdRaw !== "auto" ? insurerIdRaw : null;
}

type AdminClient = ReturnType<typeof createAdminClient>;

/** Registra o lote no banco e sobe o arquivo ao storage; devolve o erro pronto para a action, ou o client admin se deu certo. */
async function registerBatchAndUpload(supabase: Awaited<ReturnType<typeof createClient>>, params: {
  batchId: string;
  storagePath: string;
  insurerId: string | null;
  userId: string;
  file: File;
  mimeType: string;
  body: ArrayBuffer | string;
}): Promise<{ failure: { success: false; error: string } } | { admin: AdminClient }> {
  const { error: insertError } = await supabase.from("insurance_intake_batches").insert({
    id: params.batchId,
    clinic_id: DEV_CLINIC_ID,
    insurer_id: params.insurerId,
    storage_path: params.storagePath,
    original_name: params.file.name,
    mime_type: params.mimeType,
    size_bytes: params.file.size,
    status: "pending",
    uploaded_by: params.userId,
  });
  if (insertError) {
    return { failure: { success: false, error: "Você não tem permissão para enviar remessas de acolhimento." } };
  }

  const admin = createAdminClient();
  const { error: uploadError } = await admin.storage.from(DOCUMENTS_BUCKET).upload(params.storagePath, params.body, {
    contentType: params.mimeType,
    upsert: false,
  });
  if (uploadError) {
    await admin.from("insurance_intake_batches").update({ status: "failed", error: "Falha ao subir o arquivo." }).eq("id", params.batchId);
    return { failure: { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." } };
  }
  return { admin };
}

/** Sobe o PDF do lote e agenda a extração (cron pega em até 1min, ou o botão "Reprocessar" força na hora). */
export async function uploadIntakeBatch(formData: FormData): Promise<BatchUploadResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const file = formData.get("file");
  const insurerId = readInsurerId(formData);

  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione o PDF enviado pelo plano de saúde." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { success: false, error: "Arquivo maior que 25MB — não é possível enviar." };
  }
  const arrayBuffer = await file.arrayBuffer();
  // Tipo real pelos bytes (o PDF não é rasterizado nem recomprimido no
  // servidor: o texto precisa continuar legível para a extração).
  if (sniffAllowed(new Uint8Array(arrayBuffer), new Set(["application/pdf"]))?.mime !== "application/pdf") {
    return { success: false, error: "Só arquivos PDF são aceitos nesta remessa." };
  }

  const supabase = await createClient();
  const batchId = randomUUID();
  const storagePath = `intake/batches/${batchId}/${sanitizeFileName(file.name, { fallback: "arquivo.pdf", ext: "pdf" })}`;
  const stored = await registerBatchAndUpload(supabase, { batchId, storagePath, insurerId, userId: auth.userId, file, mimeType: "application/pdf", body: arrayBuffer });
  if ("failure" in stored) return stored.failure;

  await insertAuditLog(stored.admin, {
    table: "insurance_intake_batches",
    rowId: batchId,
    action: "intake_batch_uploaded",
    actorId: auth.userId,
    clinicId: DEV_CLINIC_ID,
    after: { insurer_id: insurerId, original_name: file.name },
  });

  // Processa já, sem esperar o próximo minuto do cron — `after()` roda
  // depois da resposta ser entregue, mas ainda dentro do tempo de vida da
  // função serverless (maxDuration), diferente de só disparar a Promise sem
  // aguardar (que pode ser encerrada no meio em ambientes serverless). Se
  // falhar aqui mesmo assim, o cron cobre no minuto seguinte.
  after(() => claimAndProcessIntakeBatches({ batchId }).catch((err) => console.error("[Intake] Falha ao processar lote na hora:", err)));

  revalidatePath("/supervisao");
  return { success: true, batchId };
}

/**
 * Caminho complementar a `uploadIntakeBatch`: em vez do PDF bruto (extraído
 * por Gemini/regex nativo), recebe o .json já estruturado que o supervisor
 * gerou localmente com `scripts/extract_convenio_patients.py` — útil para
 * layouts conhecidos (ex.: "CONTROLE PORTO TERAPIAS"/NAU Unimed) em que o
 * parser em tabela do script é mais confiável que o texto linearizado do
 * PDF. Não passa pela IA nem pelo cron: cria o lote e já grava os leads.
 */
export async function uploadIntakeExtractedBatch(formData: FormData): Promise<BatchUploadResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const file = formData.get("file");
  const insurerId = readInsurerId(formData);

  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione o arquivo .json gerado pelo script de extração." };
  }
  if (!file.name.toLowerCase().endsWith(".json")) {
    return { success: false, error: "Esta remessa aceita apenas o .json gerado por scripts/extract_convenio_patients.py." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { success: false, error: "Arquivo maior que 25MB — não é possível enviar." };
  }

  const fileText = await file.text();
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(fileText);
  } catch {
    return { success: false, error: "O arquivo não é um JSON válido." };
  }

  const records = parsePythonIntakeRecords(rawJson);
  if (records.length === 0) {
    return { success: false, error: "Nenhum paciente reconhecido no JSON enviado — confira se é a saída do script." };
  }

  const supabase = await createClient();
  const batchId = randomUUID();
  const storagePath = `intake/batches/${batchId}/${sanitizeFileName(file.name)}`;
  const stored = await registerBatchAndUpload(supabase, { batchId, storagePath, insurerId, userId: auth.userId, file, mimeType: "application/json", body: fileText });
  if ("failure" in stored) return stored.failure;

  await insertAuditLog(stored.admin, {
    table: "insurance_intake_batches",
    rowId: batchId,
    action: "intake_batch_uploaded",
    actorId: auth.userId,
    clinicId: DEV_CLINIC_ID,
    after: { insurer_id: insurerId, original_name: file.name, source: "python_table_extraction" },
  });

  const insurerName = insurerId ? (await supabase.from("insurers").select("name").eq("id", insurerId).maybeSingle()).data?.name ?? null : null;
  const extraction = mapPythonRecordsToIntakeExtraction(records, insurerName);
  const outcome = await ingestPreExtractedIntakeBatch({ id: batchId, clinic_id: DEV_CLINIC_ID, insurer_id: insurerId }, extraction, "python-table");

  if (outcome.status === "failed") {
    return { success: false, error: outcome.error ?? "Falha ao processar o arquivo importado." };
  }

  revalidatePath("/supervisao");
  return { success: true, batchId };
}

export async function reprocessIntakeBatch(batchId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };
  const supabase = await createClient();
  const { data: batch } = await supabase.from("insurance_intake_batches").select("id").eq("id", batchId).maybeSingle();
  if (!batch) return { success: false, error: "Lote não encontrado." };

  const results = await claimAndProcessIntakeBatches({ batchId });
  const result = results[0];
  if (!result || result.status === "failed") {
    return { success: false, error: result?.error ?? "Não foi possível reprocessar agora." };
  }
  revalidatePath("/supervisao");
  return { success: true };
}

/**
 * Exclui um lote inteiro (e seus leads/arquivos em cascata). Bloqueada se
 * algum lead já tiver virado agendamento — nesse caso é preciso cancelar
 * cada acolhimento individualmente antes de remover o lote.
 */
export async function deleteIntakeBatch(batchId: string): Promise<SimpleResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const admin = createAdminClient();

  const { data: batch } = await supabase.from("insurance_intake_batches").select("*").eq("id", batchId).maybeSingle();
  if (!batch) return { success: false, error: "Lote não encontrado." };

  const { data: leads } = await supabase.from("insurance_intake_leads").select("id, status, patient_id").eq("batch_id", batchId);
  if ((leads ?? []).some((l) => l.status === "scheduled")) {
    return { success: false, error: "Este lote tem acolhimento(s) já agendado(s) — cancele-os individualmente antes de excluir o lote." };
  }

  for (const lead of leads ?? []) {
    if (lead.patient_id) await archivePatientIfNoAppointments(admin, lead.patient_id);
  }

  const leadIds = (leads ?? []).map((l) => l.id);
  if (leadIds.length > 0) {
    const { data: files } = await admin.from("insurance_intake_lead_files").select("storage_path, document_id").in("lead_id", leadIds);
    const orphanPaths = (files ?? []).filter((f) => !f.document_id).map((f) => f.storage_path);
    if (orphanPaths.length > 0) await admin.storage.from(DOCUMENTS_BUCKET).remove(orphanPaths);
  }

  if (batch.storage_path) {
    await admin.storage.from(DOCUMENTS_BUCKET).remove([batch.storage_path]);
  }

  const { error } = await admin.from("insurance_intake_batches").delete().eq("id", batchId);
  if (error) return { success: false, error: "Não foi possível excluir o lote." };

  await insertAuditLog(admin, {
    table: "insurance_intake_batches",
    rowId: batchId,
    action: "intake_batch_deleted",
    actorId: auth.userId,
    clinicId: batch.clinic_id,
    after: { leads_count: leadIds.length },
  });

  revalidatePath("/supervisao");
  return { success: true };
}

export async function getIntakeBatchPdfUrl(batchId: string): Promise<UrlResult> {
  const auth = await requireSupervisor();
  if ("error" in auth) return { success: false, error: auth.error };

  const supabase = await createClient();
  const { data: batch } = await supabase.from("insurance_intake_batches").select("id, storage_path, clinic_id").eq("id", batchId).maybeSingle();
  if (!batch) return { success: false, error: "Lote não encontrado." };

  const admin = createAdminClient();
  const { data: signed, error } = await admin.storage.from(DOCUMENTS_BUCKET).createSignedUrl(batch.storage_path, SIGNED_URL_TTL_SECONDS);
  if (error || !signed) return { success: false, error: "Não foi possível gerar o link do arquivo." };

  await insertAuditLog(admin, { table: "insurance_intake_batches", rowId: batch.id, action: "download", actorId: auth.userId, clinicId: batch.clinic_id });

  return { success: true, url: signed.signedUrl };
}
