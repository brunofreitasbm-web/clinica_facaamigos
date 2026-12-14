"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import { sanitizeFileName } from "@/lib/file-name";
import { DOCUMENT_UPLOAD_MIMES, IMAGE_UPLOAD_MIMES, sniffAllowed } from "@/lib/upload-bytes";
import {
  isValidDocumentRequestStatus,
  type DocumentRequestStatus,
  type DocumentRequestType,
} from "@/lib/document-requests-pure";
import type { ActionResult } from "@/lib/action-result";

export type PendingDocumentRequest = {
  id: string;
  patientId: string;
  patientName: string;
  requestType: DocumentRequestType;
  note: string | null;
  status: DocumentRequestStatus;
  createdAt: string;
};

const MAX_DOC_BYTES = 25 * 1024 * 1024;

export async function listPendingDocumentRequests(): Promise<PendingDocumentRequest[]> {
  const staff = await requireStaff(["gestor", "supervisor", "recepcao"]);
  if (!staff.ok) return [];
  const supabase = await createClient();
  const { data } = await (supabase as any)
    .from("family_document_requests")
    .select("id, patient_id, request_type, note, status, created_at, patients(full_name)")
    .in("status", ["solicitado", "em_preparo"])
    .order("created_at", { ascending: true })
    .limit(50)
    .then((r: any) => r, () => ({ data: null }));

  return ((data as any[]) ?? []).map((row) => {
    const pt = Array.isArray(row.patients) ? row.patients[0] : row.patients;
    return {
      id: row.id,
      patientId: row.patient_id,
      patientName: pt?.full_name ?? "Paciente",
      requestType: row.request_type as DocumentRequestType,
      note: row.note ?? null,
      status: row.status as DocumentRequestStatus,
      createdAt: row.created_at,
    };
  });
}

export async function updateFamilyDocumentRequest(
  requestId: string,
  formData: FormData,
): Promise<ActionResult> {
  const staff = await requireStaff(["gestor", "supervisor", "recepcao"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const statusRaw = String(formData.get("status") ?? "");
  if (!isValidDocumentRequestStatus(statusRaw)) {
    return { success: false, error: "Status inválido." };
  }
  const staffNote = String(formData.get("staff_note") ?? "").trim() || null;
  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;

  const supabase = await createClient();
  const { data: reqRow } = await (supabase as any)
    .from("family_document_requests")
    .select("id, patient_id, request_type")
    .eq("id", requestId)
    .maybeSingle();

  if (!reqRow?.patient_id) {
    return { success: false, error: "Solicitação não encontrada." };
  }

  let documentId: string | null = null;
  if (hasFile) {
    if (file.size > MAX_DOC_BYTES) {
      return { success: false, error: "O arquivo deve ter no máximo 25 MB." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const allowed = sniffAllowed(bytes, new Set([...DOCUMENT_UPLOAD_MIMES, ...IMAGE_UPLOAD_MIMES]));
    if (!allowed) {
      return { success: false, error: "Envie um PDF ou imagem (JPG, PNG, WebP)." };
    }
    const safeName = sanitizeFileName(file.name || `documento.${allowed.ext}`);
    const storagePath = `patients/${reqRow.patient_id}/requested-${randomUUID()}-${safeName}`;
    const admin = createAdminClient();
    const { error: uploadErr } = await admin.storage
      .from(CLINIC_DOCUMENTS_BUCKET)
      .upload(storagePath, bytes, { contentType: allowed.mime, upsert: false });
    if (uploadErr) {
      return { success: false, error: "Não foi possível salvar o arquivo." };
    }
    const category =
      reqRow.request_type === "declaracao_comparecimento" ? "outro" : "relatorio";
    const { data: createdDoc, error: docErr } = await supabase
      .from("documents")
      .insert({
        patient_id: reqRow.patient_id,
        category,
        storage_path: storagePath,
        uploaded_by: staff.userId,
        shared_with_family: true,
        note: staffNote,
      })
      .select("id")
      .single();
    if (docErr || !createdDoc) {
      return { success: false, error: "Arquivo enviado, mas falhou ao registrar documento." };
    }
    documentId = createdDoc.id;
  }

  const { error: updErr } = await (supabase as any)
    .from("family_document_requests")
    .update({
      status: documentId ? "disponivel" : statusRaw,
      staff_note: staffNote,
      ...(documentId ? { document_id: documentId } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", requestId);

  if (updErr) {
    return { success: false, error: "Não foi possível atualizar a solicitação." };
  }

  revalidatePath("/supervisao");
  revalidatePath("/familia");
  return { success: true };
}
