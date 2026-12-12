"use server";

import { CLINIC_DOCUMENTS_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { DOCUMENT_CATEGORIES, isSignableCategory } from "@/lib/document-categories";
import { CLINIC_WEBSITE } from "@/lib/clinic-identity";
import { sendTwilioWhatsApp } from "@/lib/twilio";
import { sanitizeFileName } from "@/lib/file-name";
import { DOCUMENT_UPLOAD_MIMES, sniffAllowed } from "@/lib/upload-bytes";
import type { ActionResult } from "@/lib/action-result";

type UrlResult = { success: true; url: string } | { success: false; error: string };
type SendSignatureResult =
  | { success: true; message: string }
  | { success: false; error: string };

// Mesmo limite do bucket `clinic-documents` (25MB, já configurado no Storage).
const MAX_FILE_BYTES = 25 * 1024 * 1024;
// Teto do PRD §11 — nunca aumentar.

/**
 * Remove a linha de `documents` criada nesta mesma requisição quando o
 * upload pro Storage falha depois do insert (compensação). Usa o client
 * admin porque `documents` não tem policy de DELETE pra nenhum papel — o
 * client de sessão simplesmente não apagaria nada (RLS filtra silenciosamente,
 * sem erro). Não é um novo bypass de decisão de acesso: a linha só existe
 * porque a RLS já aprovou o INSERT segundos antes, nesta mesma chamada.
 */
async function rollbackInsertedDocument(documentId: string) {
  try {
    const admin = createAdminClient();
    await admin.from("documents").delete().eq("id", documentId);
  } catch {
    // Se nem o admin client estiver configurado, não há como reverter — o
    // erro principal (upload falhou) já é retornado ao usuário de qualquer
    // forma; a linha órfã fica para limpeza manual.
  }
}

export async function uploadDocument(
  patientId: string,
  formData: FormData,
): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  if (!patientId) return { success: false, error: "Paciente inválido." };

  const file = formData.get("file");
  const category = String(formData.get("category") ?? "");
  const validUntilRaw = String(formData.get("valid_until") ?? "").trim();
  const sharedWithFamily = formData.get("shared_with_family") === "on";

  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione um arquivo." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { success: false, error: "Arquivo maior que 25MB — não é possível enviar." };
  }
  if (!DOCUMENT_CATEGORIES.some((c) => c.value === category)) {
    return { success: false, error: "Selecione uma categoria válida." };
  }

  // O tipo vem dos bytes, não de `file.type`/`accept` (controlados pelo
  // cliente): `documents` não tem coluna de mime — o tipo servido depois sai
  // da extensão do `storage_path`, que por isso também vem do tipo real.
  const arrayBuffer = await file.arrayBuffer();
  const sniffed = sniffAllowed(new Uint8Array(arrayBuffer), DOCUMENT_UPLOAD_MIMES);
  if (!sniffed) {
    return { success: false, error: "Formato não suportado — envie PDF, JPG, PNG, WEBP ou HEIC." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // O caminho no Storage já embute o id do documento, então geramos o id
  // na aplicação (em vez de deixar o banco gerar) — permite montar
  // `storage_path` e inserir tudo de uma vez, sem um UPDATE posterior (que
  // exigiria uma policy de UPDATE que o terapeuta não tem em `documents`).
  const documentId = randomUUID();
  const storagePath = `${patientId}/${documentId}/${sanitizeFileName(file.name, { ext: sniffed.ext })}`;

  // 1) INSERT primeiro, com o client de sessão: a RLS de `documents` é o
  // portão real. Se este usuário não puder anexar documento a este
  // paciente, a action falha aqui — nada toca o Storage.
  const { error: insertError } = await supabase.from("documents").insert({
    id: documentId,
    patient_id: patientId,
    category,
    storage_path: storagePath,
    uploaded_by: user.id,
    valid_until: validUntilRaw || null,
    shared_with_family: sharedWithFamily,
  });

  if (insertError) {
    return {
      success: false,
      error: "Você não tem permissão para anexar documentos a este paciente.",
    };
  }

  // 2) Só depois do insert confirmado, o client admin sobe o arquivo pro
  // bucket privado (sem policy de Storage — só service-role acessa).
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    await rollbackInsertedDocument(documentId);
    return {
      success: false,
      error: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada — avise o time técnico.",
    };
  }

  const { error: uploadError } = await admin.storage
    .from(CLINIC_DOCUMENTS_BUCKET)
    .upload(storagePath, arrayBuffer, {
      contentType: sniffed.mime,
      upsert: false,
    });

  if (uploadError) {
    await rollbackInsertedDocument(documentId);
    return { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." };
  }

  revalidatePath(`/recepcao/pacientes/${patientId}`);
  // A lista de Pacientes mostra a pílula de documento faltando: some ao anexar.
  revalidatePath("/recepcao/pacientes");
  // Este action é reusado pela ficha do terapeuta (components/prontuario/
  // document-upload-form.tsx é importado de app/terapeuta/paciente/
  // [patientId]/page.tsx) — revalida os dois caminhos possíveis.
  revalidatePath(`/terapeuta/paciente/${patientId}`);
  return { success: true };
}

export async function getDocumentUrl(documentId: string): Promise<UrlResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  if (!documentId) return { success: false, error: "Documento inválido." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // 1) SELECT primeiro, com o client de sessão: se a RLS bloquear (usuário
  // sem acesso a este documento) ou o documento não existir, o resultado
  // vem vazio nos dois casos — nunca revelamos qual dos dois foi.
  const { data: doc } = await supabase
    .from("documents")
    .select("id, storage_path, patients(clinic_id)")
    .eq("id", documentId)
    .maybeSingle();

  if (!doc) {
    return { success: false, error: "Documento não encontrado." };
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return {
      success: false,
      error: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada — avise o time técnico.",
    };
  }

  const { data: signed, error: signedError } = await admin.storage
    .from(CLINIC_DOCUMENTS_BUCKET)
    .createSignedUrl(doc.storage_path, SIGNED_URL_TTL_SECONDS);

  if (signedError || !signed) {
    return { success: false, error: "Não foi possível gerar o link do documento. Tente de novo." };
  }

  // Registro de download exigido pelo PRD §9.5 — o trigger genérico de
  // audit só cobre INSERT/UPDATE/DELETE de tabela, não leitura, por isso
  // este insert manual em `audit_log`.
  const clinicId = (doc.patients as { clinic_id: string } | null)?.clinic_id ?? null;
  await admin.from("audit_log").insert({
    table_name: "documents",
    row_id: doc.id,
    action: "download",
    actor_id: user.id,
    clinic_id: clinicId,
  });

  return { success: true, url: signed.signedUrl };
}

/**
 * Dispara por WhatsApp o link de assinatura eletrônica (/assinar/[documentId],
 * ver app/assinar/[documentId]/signature-actions.ts) para o responsável
 * financeiro do paciente. Disparo manual — quem sobe o documento decide
 * quando mandar, em vez de sair automaticamente no upload.
 */
export async function sendSignatureRequestWhatsApp(documentId: string): Promise<SendSignatureResult> {
  const staff = await requireStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  if (!documentId) return { success: false, error: "Documento inválido." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // SELECT com o client de sessão: a RLS de `documents` é o portão real —
  // se este usuário não tiver acesso a este documento, cai no mesmo erro de
  // "não encontrado" de baixo, sem revelar qual dos dois motivos foi.
  const { data: doc } = await supabase
    .from("documents")
    .select("id, category, patient_id, patients(full_name)")
    .eq("id", documentId)
    .maybeSingle();

  if (!doc) {
    return { success: false, error: "Documento não encontrado." };
  }

  if (!isSignableCategory(doc.category)) {
    return {
      success: false,
      error: "Esta categoria de documento não é assinada eletronicamente por este canal.",
    };
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return {
      success: false,
      error: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada — avise o time técnico.",
    };
  }

  const { data: guardian } = await admin
    .from("guardians")
    .select("phone")
    .eq("patient_id", doc.patient_id)
    .order("is_financial", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!guardian?.phone) {
    return {
      success: false,
      error: "Nenhum telefone de responsável cadastrado para este paciente.",
    };
  }

  const patientName = (doc.patients as { full_name: string } | null)?.full_name ?? "seu filho(a)";
  const link = `${CLINIC_WEBSITE}/assinar/${documentId}`;

  const result = await sendTwilioWhatsApp({
    to: guardian.phone,
    message: `Olá! Você tem um documento pendente de assinatura eletrônica referente ao acompanhamento de ${patientName}. Acesse o link para assinar: ${link}`,
  });

  if (!result.success) {
    return { success: false, error: "Não foi possível enviar o WhatsApp. Verifique o telefone cadastrado e tente de novo." };
  }

  return { success: true, message: "Link de assinatura enviado por WhatsApp ao responsável." };
}
