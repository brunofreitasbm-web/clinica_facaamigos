import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import type { Supa } from "@/lib/supa";

/**
 * Guarda o PDF da guia no prontuário e devolve o id do documento. Falha não bloqueia a guia: devolve null.
 * O INSERT em `documents` com o client de sessão é o portão de permissão; o upload só vem depois dele.
 */
export async function saveGuideDocument(supabase: Supa, patientId: string, file: FormDataEntryValue, userId: string): Promise<string | null> {
  if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) return null;
  const id = randomUUID();
  const path = `${patientId}/${id}/guia.pdf`;
  const { error } = await supabase
    .from("documents")
    .insert({ id, patient_id: patientId, category: "autorizacao", storage_path: path, uploaded_by: userId, shared_with_family: false });
  if (error) return null;
  const { error: uploadError } = await createAdminClient()
    .storage.from(CLINIC_DOCUMENTS_BUCKET)
    .upload(path, file, { contentType: "application/pdf" });
  if (uploadError) {
    console.error("[guia] upload do PDF falhou", uploadError.message);
    await createAdminClient().from("documents").delete().eq("id", id);
    return null;
  }
  return id;
}
