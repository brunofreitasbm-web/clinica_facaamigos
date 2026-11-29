import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import { requireStaff } from "@/lib/require-staff";
import { isUuid } from "@/lib/uuid";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { lastPhoneDigits8 } from "@/lib/phone";
import { DOCUMENT_CATEGORIES } from "@/lib/document-categories";

const VALID_DOCUMENT_CATEGORIES = new Set<string>(DOCUMENT_CATEGORIES.map((c) => c.value));

/**
 * `documents.category` tem CHECK constraint: um valor fora da lista faz o
 * insert falhar e o arquivo (já copiado no Storage) some do prontuário. As
 * fontes aqui usam vocabulários próprios — `insurance_intake_lead_files.kind`
 * tem 'guia', que na tabela de documentos se chama 'autorizacao'.
 */
function toDocumentCategory(raw: string | null | undefined, mime: string): string {
  if (raw === "guia") return "autorizacao";
  if (raw && VALID_DOCUMENT_CATEGORIES.has(raw)) return raw;
  // Sem pista de tipo: "outro" (a recepção reclassifica). Chutar "laudo" para
  // todo PDF poluía o prontuário com guias, RGs e comprovantes rotulados errado.
  void mime;
  return "outro";
}

type MediaTransferSummary = { transferred: number; failed: number };

type TransferContext = {
  admin: ReturnType<typeof createAdminClient>;
  patientId: string;
  actorId: string | null | undefined;
  summary: MediaTransferSummary;
  coveredUrls: Set<string>;
};

type TwilioMediaTools = typeof import("@/lib/registration-drafts-ingest");

async function copyToPatient(
  ctx: TransferContext,
  sourcePath: string,
  category: string,
  note: string,
): Promise<string | null> {
  const { admin, patientId, actorId } = ctx;
  const docId = randomUUID();
  const baseName = sourcePath.split("/").pop() ?? `arquivo_${Date.now()}`;
  const destPath = `${patientId}/${docId}/${baseName}`;

  const { error: copyErr } = await admin.storage.from(CLINIC_DOCUMENTS_BUCKET).copy(sourcePath, destPath);
  if (copyErr) {
    console.error("Erro ao copiar arquivo para o prontuário:", copyErr.message);
    return null;
  }

  const { error: insertErr } = await admin.from("documents").insert({
    id: docId,
    patient_id: patientId,
    category,
    storage_path: destPath,
    uploaded_by: actorId || DEV_CLINIC_ID,
    shared_with_family: false,
    note,
  });
  if (insertErr) {
    console.error("Erro ao registrar documento no prontuário:", insertErr.message);
    // Não deixa o arquivo órfão no Storage sem linha em `documents`.
    await admin.storage.from(CLINIC_DOCUMENTS_BUCKET).remove([destPath]);
    return null;
  }
  return docId;
}

async function transferDraftFiles(ctx: TransferContext, last8: string) {
  const { admin, patientId, summary, coveredUrls } = ctx;
  const { data: drafts } = await admin
    .from("registration_drafts")
    .select("id")
    .or(`source_phone.ilike.%${last8}%,patient_id.eq.${patientId}`);

  const draftIds = (drafts ?? []).map((d) => d.id);
  if (draftIds.length === 0) return;

  const { data: draftFiles } = await admin
    .from("registration_draft_files")
    .select("id, storage_path, mime_type, detected_type, document_id, twilio_media_url")
    .in("draft_id", draftIds);

  for (const file of draftFiles ?? []) {
    if (file.twilio_media_url) coveredUrls.add(file.twilio_media_url);
    if (file.document_id) continue;

    const docId = await copyToPatient(
      ctx,
      file.storage_path,
      toDocumentCategory(file.detected_type, file.mime_type),
      "Enviado no rascunho de cadastro assistido por IA",
    );
    if (!docId) {
      summary.failed += 1;
      continue;
    }
    summary.transferred += 1;
    await admin.from("registration_draft_files").update({ document_id: docId }).eq("id", file.id);
  }

  await admin
    .from("registration_drafts")
    .update({ status: "validated", patient_id: patientId })
    .in("id", draftIds);
}

async function transferIntakeFiles(ctx: TransferContext, last8: string) {
  const { admin, patientId, summary, coveredUrls } = ctx;
  const { data: intakeLeads } = await admin
    .from("insurance_intake_leads")
    .select("id")
    .or(`phone_e164.ilike.%${last8}%,patient_id.eq.${patientId}`);

  const leadIds = (intakeLeads ?? []).map((l) => l.id);
  if (leadIds.length === 0) return;

  const { data: intakeFiles } = await admin
    .from("insurance_intake_lead_files")
    .select("id, storage_path, kind, mime_type, document_id, twilio_media_url")
    .in("lead_id", leadIds);

  for (const file of intakeFiles ?? []) {
    if (file.twilio_media_url) coveredUrls.add(file.twilio_media_url);
    if (file.document_id) continue;

    const docId = await copyToPatient(
      ctx,
      file.storage_path,
      toDocumentCategory(file.kind, file.mime_type),
      "Enviado no acolhimento de plano de saúde",
    );
    if (!docId) {
      summary.failed += 1;
      continue;
    }
    summary.transferred += 1;
    await admin.from("insurance_intake_lead_files").update({ document_id: docId }).eq("id", file.id);
  }
}

function categoryFromMessageBody(body: string | null, mime: string): string {
  const bodyLower = (body || "").toLowerCase();
  let category = toDocumentCategory(null, mime);
  if (bodyLower.includes("laudo") || bodyLower.includes("diagnostico") || bodyLower.includes("relatorio")) category = "laudo";
  else if (bodyLower.includes("pedido") || bodyLower.includes("encaminhamento") || bodyLower.includes("medico")) category = "pedido_medico";
  else if (bodyLower.includes("carteirinha") || bodyLower.includes("cartao") || bodyLower.includes("plano")) category = "carteirinha";
  else if (bodyLower.includes("termo") || bodyLower.includes("lgpd")) category = "termo";
  return category;
}

async function storeMessageMedia(
  ctx: TransferContext,
  msg: { id: string; body: string | null; sent_at: string | null },
  downloaded: { buffer: Buffer; mime: string },
  extensionFor: TwilioMediaTools["extensionFor"],
) {
  const { admin, patientId, actorId, summary } = ctx;
  const docId = randomUUID();
  const fileName = `whatsapp_${msg.id}_${Date.now()}.${extensionFor(downloaded.mime)}`;
  const storagePath = `${patientId}/${docId}/${fileName}`;

  const { error: uploadErr } = await admin.storage
    .from(CLINIC_DOCUMENTS_BUCKET)
    .upload(storagePath, downloaded.buffer, { contentType: downloaded.mime, upsert: false });
  if (uploadErr) {
    console.error("Erro ao subir mídia da conversa:", uploadErr.message);
    summary.failed += 1;
    return;
  }

  const { error: insertErr } = await admin.from("documents").insert({
    id: docId,
    patient_id: patientId,
    category: categoryFromMessageBody(msg.body, downloaded.mime),
    storage_path: storagePath,
    uploaded_by: actorId || DEV_CLINIC_ID,
    uploaded_at: msg.sent_at || new Date().toISOString(),
    shared_with_family: false,
    note: "Anexo enviado pelo responsável no WhatsApp",
  });
  if (insertErr) {
    console.error("Erro ao registrar mídia da conversa no prontuário:", insertErr.message);
    await admin.storage.from(CLINIC_DOCUMENTS_BUCKET).remove([storagePath]);
    summary.failed += 1;
    return;
  }
  summary.transferred += 1;
}

async function transferMessageMedia(ctx: TransferContext, conversationId: string, tools: TwilioMediaTools) {
  const { admin, summary, coveredUrls } = ctx;

  const { data: messages } = await admin
    .from("messages")
    .select("id, body, media_url, sent_at")
    .eq("conversation_id", conversationId)
    .not("media_url", "is", null)
    .order("sent_at", { ascending: true });

  for (const msg of messages ?? []) {
    if (!msg.media_url) continue;
    const mediaUrls = msg.media_url.split(/[\s,]+/).filter((u) => /^https?:\/\//.test(u));

    for (const url of mediaUrls) {
      if (coveredUrls.has(url)) continue;
      coveredUrls.add(url);

      try {
        const downloaded = await tools.downloadTwilioMedia(url);
        if (!downloaded) {
          summary.failed += 1;
          continue;
        }
        await storeMessageMedia(ctx, msg, downloaded, tools.extensionFor);
      } catch (mediaErr) {
        console.error("Erro ao transferir mídia da mensagem:", mediaErr);
        summary.failed += 1;
      }
    }
  }
}

/**
 * Transfere todos os arquivos (PDFs e imagens) enviados pelo responsável na conversa,
 * rascunhos de cadastro e acolhimentos para a tabela `documents` (Prontuário do Paciente).
 *
 * Rascunhos e acolhimento vêm primeiro: o mesmo arquivo que o bot recebeu por
 * WhatsApp existe também em `messages.media_url`, e sem esse cuidado ele
 * entrava duas vezes no prontuário. Esses registros guardam `twilio_media_url`,
 * então as mensagens só baixam o que ainda não foi coberto.
 */
export async function transferConversationMediaToPatientDocuments(
  conversationId: string,
  patientId: string,
  actorId?: string | null,
): Promise<MediaTransferSummary> {
  const summary: MediaTransferSummary = { transferred: 0, failed: 0 };

  // Os ids entram em filtros `.or()` do PostgREST e em caminhos do Storage:
  // só UUID. E, como roda com service_role, só equipe pode disparar.
  if (!isUuid(conversationId) || !isUuid(patientId)) return summary;
  const staff = await requireStaff();
  if (!staff.ok) return summary;

  try {
    const admin = createAdminClient();
    const ctx: TransferContext = { admin, patientId, actorId: staff.userId, summary, coveredUrls: new Set<string>() };

    const { data: conversation } = await admin
      .from("twilio_conversations")
      .select("phone_number")
      .eq("id", conversationId)
      .maybeSingle();

    const last8 = lastPhoneDigits8(conversation?.phone_number || "");
    const tools = await import("@/lib/registration-drafts-ingest");

    if (last8.length >= 8) await transferDraftFiles(ctx, last8);
    if (last8.length >= 8) await transferIntakeFiles(ctx, last8);
    await transferMessageMedia(ctx, conversationId, tools);
  } catch (err) {
    console.error("Exceção ao transferir mídias da conversa para o prontuário do paciente:", err);
    summary.failed += 1;
  }

  return summary;
}
