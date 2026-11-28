"use server";

import { CLINIC_DOCUMENTS_BUCKET } from "@/lib/file-access";
import crypto from "crypto";
import { headers } from "next/headers";
import { renderToBuffer } from "@react-pdf/renderer";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestFamilyOtp } from "@/app/login/otp-actions";
import { sendEmail, renderBrandEmailHtml } from "@/lib/email";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { extractClientIp } from "@/lib/checkin-security";
import { DOCUMENT_CATEGORY_LABEL } from "@/lib/document-categories";
import { isDevEnvironment } from "@/lib/dev-only";
import { maskPersonName, signatureValidationCode } from "@/lib/pii-mask";
import { SignatureReceiptDocument } from "@/lib/signature-receipt-pdf";
import {
  OTP_MAX_ATTEMPTS,
  findGuardianByPhone,
  getOtpHashKey,
  maskEmail,
  normalizeDigits,
  otpMatches,
  signerCpfMatches,
} from "@/lib/family-otp-pure";

/**
 * Únicas categorias de `documents` liberadas para o fluxo de assinatura
 * eletrônica por OTP em /assinar/[documentId] — Termo LGPD, Termo de uso de
 * imagem e TCLE. Qualquer outra categoria (contrato, laudo, autorização
 * etc.) segue sendo assinada em papel na recepção; não passa por aqui.
 */
const SIGNABLE_CATEGORIES = ["termo_lgpd", "termo_imagem", "tcle"] as const;

function isSignableCategory(category: string): boolean {
  return (SIGNABLE_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Mesmo texto na tela de assinatura e no comprovante em PDF. Única diferença permitida: a tela pública
 * (sem sessão) recebe o nome do paciente abreviado (`maskPersonName`); o comprovante, gerado depois de
 * provada a identidade do responsável, leva o nome completo.
 */
function buildDocumentContent(category: string, patientName: string, uploadedAtIso: string): string {
  return `TERMO E DOCUMENTO DE ACOMPANHAMENTO CLÍNICO

Documento registrado sob a categoria: ${category}.
Paciente: ${patientName}
Data de Emissão: ${new Date(uploadedAtIso).toLocaleDateString("pt-BR")}

Este documento constitui parte integrante do Prontuário Único Unificado da Clínica Faça Amigos. A confirmação desta assinatura via código OTP declara ciência do responsável legal.`;
}

export interface DocumentSignatureData {
  id: string;
  title: string;
  category: string;
  patientId: string;
  /** Abreviado (`Gabriel S. S.`): a página é pública. */
  patientName: string;
  content: string;
  validUntil?: string | null;
  uploadedAt: string;
  isSigned: boolean;
  signatureDetails?: {
    signedAt: string;
    documentHash: string;
    validationCode: string;
    emailSentTo?: string | null;
  } | null;
}

/**
 * Documento de demonstração da tela de assinatura. Só existe fora de produção: em produção o id
 * "doc-9823"/"demo" é tratado como qualquer id inexistente (antes devolvia um termo fictício e deixava
 * a página pública servir de relay de OTP sem documento real).
 */
function isDemoDocument(documentId: string): boolean {
  return (documentId === "doc-9823" || documentId === "demo") && isDevEnvironment();
}

/**
 * Busca dados do documento para exibição na tela de assinatura digital.
 *
 * Action PÚBLICA (a página não tem sessão): nunca devolver CPF, telefone ou nome do responsável.
 * Quem tem o link digita telefone e CPF; o servidor confere contra o cadastro antes do OTP/assinatura.
 */
export async function getDocumentForSignature(
  documentId: string,
): Promise<{ success: boolean; data?: DocumentSignatureData; error?: string }> {
  try {
    const admin = createAdminClient();

    // Caso de Teste / Exemplo amigável para demonstração
    if (isDemoDocument(documentId)) {
      return {
        success: true,
        data: {
          id: documentId,
          title: "Termo de Consentimento Livre e Esclarecido (TCLE) — Plano Terapêutico Multidisciplinar",
          category: "termo",
          patientId: "demo-patient-id",
          patientName: "Gabriel Santos Silva",
          content: `CONTRATO DE ADESÃO E TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO PARA TRATAMENTO MULTIDISCIPLINAR (ABA, FONOAUDIOLOGIA E TERAPIA OCUPACIONAL)

1. OBJETO E FINALIDADE
Pelo presente instrumento, o Responsável Legal autoriza expressamente a equipe multidisciplinar da Clínica Faça Amigos a realizar avaliações clínicas, intervenções comportamentais baseadas na Análise do Comportamento Aplicada (ABA), fonoterapêuticas e ocupacionais para o desenvolvimento do paciente.

2. FREQUÊNCIA E PLANO TERAPÊUTICO SINGULAR (PTS)
As sessões serão conduzidas por profissionais capacitados, seguindo a frequência semanal estabelecida no Plano Terapêutico Singular (PTS), com reavaliações periódicas a cada 6 meses.

3. USO DE REGISTROS DE EVOLUÇÃO
O Responsável declara ter ciência de que todas as evoluções clínicas, metas de desenvolvimento e acompanhamentos serão devidamente registrados no Prontuário Único Unificado do paciente, garantindo o sigilo médico e a conformidade com a LGPD (Lei Geral de Proteção de Dados Pessoais).

4. CONFIRMAÇÃO DE ASSINATURA ELETRÔNICA
A validação deste documento será efetuada mediante envio e digitação de Código de Verificação Único (OTP) enviado via SMS/WhatsApp para o número cadastrado do Responsável, gerando protocolo com carimbo de integridade SHA-256 e trilha de auditoria digital.`,
          uploadedAt: new Date().toISOString(),
          isSigned: false,
        },
      };
    }

    // Busca real no Supabase
    const { data: doc, error: docError } = await admin
      .from("documents")
      .select("id, category, storage_path, uploaded_at, valid_until, patient_id")
      .eq("id", documentId)
      .maybeSingle();

    if (docError || !doc) {
      return { success: false, error: "Documento não encontrado ou link expirado." };
    }

    if (!isSignableCategory(doc.category)) {
      return {
        success: false,
        error: "Este documento não está habilitado para assinatura eletrônica por este canal.",
      };
    }

    const { data: patient } = await admin
      .from("patients")
      .select("full_name")
      .eq("id", doc.patient_id)
      .maybeSingle();

    const { data: signature } = await (admin as any)
      .from("document_signatures")
      .select("*")
      .eq("document_id", documentId)
      .eq("status", "assinado")
      .maybeSingle();

    return {
      success: true,
      data: {
        id: doc.id,
        title: `Documento Terapêutico — Categoria: ${doc.category.toUpperCase()}`,
        category: doc.category,
        patientId: doc.patient_id,
        patientName: maskPersonName(patient?.full_name) || "Paciente",
        content: buildDocumentContent(doc.category, maskPersonName(patient?.full_name) || "N/A", doc.uploaded_at),
        validUntil: doc.valid_until,
        uploadedAt: doc.uploaded_at,
        isSigned: Boolean(signature),
        signatureDetails: signature
          ? {
              signedAt: signature.signed_at,
              documentHash: String(signature.document_hash).substring(0, 16).toUpperCase(),
              validationCode: signatureValidationCode(signature.document_hash),
              emailSentTo: signature.email_sent_to ? maskEmail(signature.email_sent_to) : null,
            }
          : null,
      },
    };
  } catch (err: unknown) {
    console.error("Erro ao buscar documento:", err);
    return { success: false, error: "Erro interno ao carregar documento." };
  }
}

type AdminClient = ReturnType<typeof createAdminClient>;
type SigningGuardianRow = { id: string; phone: string | null; cpf: string | null; email: string | null };

/** Documento assinável + responsáveis do paciente (a prova de identidade é o telefone de um deles). */
async function loadSignableDocument(
  admin: AdminClient,
  documentId: string,
): Promise<
  | { ok: true; doc: { patient_id: string; category: string; uploaded_at: string; uploaded_by: string }; guardians: SigningGuardianRow[] }
  | { ok: false; error: string }
> {
  const { data: doc } = await admin
    .from("documents")
    .select("patient_id, category, uploaded_at, uploaded_by")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { ok: false, error: "Documento não encontrado ou link expirado." };
  if (!isSignableCategory(doc.category)) {
    return { ok: false, error: "Este documento não está habilitado para assinatura eletrônica por este canal." };
  }
  const { data: guardians } = await admin
    .from("guardians")
    .select("id, phone, cpf, email")
    .eq("patient_id", doc.patient_id);
  return { ok: true, doc, guardians: (guardians ?? []) as SigningGuardianRow[] };
}

const PHONE_NOT_GUARDIAN_ERROR =
  "Este telefone não está cadastrado como responsável deste paciente. Use o número informado na clínica.";

/**
 * Solicita o código OTP via SMS/WhatsApp Twilio para o responsável. O telefone precisa ser de um
 * responsável do paciente dono do documento: a página é pública e não pode servir para disparar
 * código para o número de qualquer família cadastrada.
 */
export async function sendSignatureOtpCode(
  documentId: string,
  rawPhone: string,
): Promise<{ success: boolean; error?: string; message?: string }> {
  if (!isDemoDocument(documentId)) {
    const loaded = await loadSignableDocument(createAdminClient(), documentId);
    if (!loaded.ok) return { success: false, error: loaded.error };
    if (!findGuardianByPhone(loaded.guardians, normalizeDigits(rawPhone))) {
      return { success: false, error: PHONE_NOT_GUARDIAN_ERROR };
    }
  }
  return await requestFamilyOtp(rawPhone);
}

/**
 * Valida o código OTP e registra a Assinatura Eletrônica no Prontuário Unificado.
 * O telefone que recebeu o OTP tem de ser o de um responsável do paciente do documento (e o CPF
 * informado, o dele); essa conferência vem antes de gastar o código.
 */
export async function confirmDocumentSignature(params: {
  documentId: string;
  rawPhone: string;
  otpCode: string;
  signerName: string;
  signerCpf: string;
}): Promise<{
  success: boolean;
  error?: string;
  signatureDetails?: {
    signedAt: string;
    documentHash: string;
    validationCode: string;
  };
}> {
  const digits = normalizeDigits(params.rawPhone);
  const cleanCode = params.otpCode.trim();

  if (!digits || cleanCode.length !== 6) {
    return { success: false, error: "Informe um telefone válido e o código de 6 dígitos." };
  }

  const admin = createAdminClient();
  const isDemo = isDemoDocument(params.documentId);

  // 1. Amarra o telefone ao responsável do documento
  let loaded: Extract<Awaited<ReturnType<typeof loadSignableDocument>>, { ok: true }> | null = null;
  let matchedGuardian: SigningGuardianRow | null = null;
  if (!isDemo) {
    const result = await loadSignableDocument(admin, params.documentId);
    if (!result.ok) return { success: false, error: result.error };
    loaded = result;
    matchedGuardian = findGuardianByPhone(result.guardians, digits);
    if (!matchedGuardian) return { success: false, error: PHONE_NOT_GUARDIAN_ERROR };
    if (!signerCpfMatches(matchedGuardian.cpf, params.signerCpf)) {
      return { success: false, error: "CPF não confere com o cadastro do responsável." };
    }
  }

  // 2. Validar OTP em family_otp_codes
  const { data: otpRecords, error: otpError } = await admin
    .from("family_otp_codes")
    .select("*")
    .eq("phone", digits)
    .eq("used", false)
    .order("created_at", { ascending: false })
    .limit(1);

  if (otpError || !otpRecords || otpRecords.length === 0) {
    return {
      success: false,
      error: "Nenhum código OTP pendente encontrado para este número. Solicite um novo código.",
    };
  }

  const otp = otpRecords[0];

  if (new Date(otp.expires_at) < new Date() || otp.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      success: false,
      error: "Código expirado ou limite de tentativas excedido. Solicite um novo código.",
    };
  }

  if (!otpMatches(otp.code, cleanCode, getOtpHashKey(), digits)) {
    await admin
      .from("family_otp_codes")
      .update({ attempts: otp.attempts + 1 })
      .eq("id", otp.id);

    return {
      success: false,
      error: `Código incorreto. Tentativa ${otp.attempts + 1} de ${OTP_MAX_ATTEMPTS}.`,
    };
  }

  // Marcar OTP como utilizado
  await admin.from("family_otp_codes").update({ used: true }).eq("id", otp.id);

  // 3. Gerar Hash de Integridade (SHA-256)
  const nowIso = new Date().toISOString();
  const hashPayload = `${params.documentId}|${params.signerCpf}|${params.signerName}|${digits}|${nowIso}`;
  const documentHash = crypto.createHash("sha256").update(hashPayload).digest("hex");

  const validationCode = signatureValidationCode(documentHash);

  if (loaded && matchedGuardian) {
    const { doc } = loaded;
    const patientId = doc.patient_id;
    const guardianId = matchedGuardian.id;

    // Atualizar documento para ser acessível na família e marcar atualizado
    await admin
      .from("documents")
      .update({ shared_with_family: true })
      .eq("id", params.documentId);

    // Endereço IP de quem está assinando, extraído no servidor a partir dos
    // cabeçalhos da requisição (nunca confiar em um valor enviado pelo cliente).
    const requestHeaders = await headers();
    const signerIp = extractClientIp(requestHeaders);

    // 4. Registrar Assinatura Eletrônica em document_signatures
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any).from("document_signatures").insert({
      document_id: params.documentId,
      patient_id: patientId,
      guardian_id: guardianId,
      signer_name: params.signerName,
      signer_cpf: params.signerCpf,
      signer_phone: digits,
      signer_ip: signerIp,
      // Coluna legada NOT NULL: guarda o código de validação público, nunca o OTP digitado.
      otp_code_used: validationCode,
      document_hash: documentHash,
      signed_at: nowIso,
      status: "assinado",
    });

    // 5. Gerar o comprovante em PDF (selo + conteúdo do termo) e anexá-lo à
    // ficha do paciente como um novo `documents` — é isso que faz o
    // documento assinado "aparecer" automaticamente no prontuário/portal da
    // família, em vez de a assinatura existir só como linha em
    // `document_signatures`.
    await attachSignatureReceipt({
      admin,
      patientId,
      category: doc.category,
      uploadedBy: doc.uploaded_by,
      signerName: params.signerName,
      signerCpf: params.signerCpf,
      signerPhoneDigits: digits,
      signerIp,
      signedAtIso: nowIso,
      documentHash,
      validationCode,
    });
  }

  return {
    success: true,
    signatureDetails: {
      signedAt: nowIso,
      documentHash: documentHash.substring(0, 16).toUpperCase(),
      validationCode,
    },
  };
}

/**
 * Renderiza o PDF do comprovante de assinatura e insere como novo
 * `documents` (mesma categoria do termo original, já visível no portal da
 * família). Best-effort: se a geração/upload falhar, a assinatura em
 * `document_signatures` já foi gravada e não é desfeita — só registramos o
 * erro, para não pedir ao responsável assinar de novo por uma falha só de PDF.
 */
async function attachSignatureReceipt(params: {
  admin: ReturnType<typeof createAdminClient>;
  patientId: string;
  category: string;
  uploadedBy: string;
  signerName: string;
  signerCpf: string;
  signerPhoneDigits: string;
  signerIp: string;
  signedAtIso: string;
  documentHash: string;
  validationCode: string;
}): Promise<void> {
  const { admin, patientId, category, uploadedBy } = params;

  try {
    const { data: patient } = await admin
      .from("patients")
      .select("full_name, clinic_id")
      .eq("id", patientId)
      .maybeSingle();

    if (!patient) return;

    const clinic = await getClinicIdentity(admin, patient.clinic_id);
    const content = buildDocumentContent(category, patient.full_name, params.signedAtIso);
    const categoryLabel = DOCUMENT_CATEGORY_LABEL[category] ?? category;
    const signedAtFormatted = new Date(params.signedAtIso).toLocaleString("pt-BR");
    const maskedPhone = params.signerPhoneDigits.replace(/^(\d{2})\d+(\d{4})$/, "$1 *****$2");

    const pdfBuffer = await renderToBuffer(
      SignatureReceiptDocument({
        clinic,
        documentTitle: `Comprovante de Assinatura Eletrônica — ${categoryLabel}`,
        categoryLabel,
        patientName: patient.full_name,
        content,
        signerName: params.signerName,
        signerCpf: params.signerCpf,
        signerPhoneMasked: maskedPhone,
        signerIp: params.signerIp,
        signedAtFormatted,
        documentHash: params.documentHash,
        validationCode: params.validationCode,
      }),
    );

    const receiptId = crypto.randomUUID();
    const storagePath = `${patientId}/${receiptId}/comprovante-assinatura-${category}-${params.signedAtIso.slice(0, 10)}.pdf`;

    const { error: insertError } = await admin.from("documents").insert({
      id: receiptId,
      patient_id: patientId,
      category,
      storage_path: storagePath,
      uploaded_by: uploadedBy,
      shared_with_family: true,
    });

    if (insertError) return;

    const { error: uploadError } = await admin.storage
      .from(CLINIC_DOCUMENTS_BUCKET)
      .upload(storagePath, pdfBuffer, { contentType: "application/pdf", upsert: false });

    if (uploadError) {
      await admin.from("documents").delete().eq("id", receiptId);
    }
  } catch (err: unknown) {
    console.error("Erro ao gerar comprovante de assinatura em PDF:", err);
  }
}

/**
 * Envia cópia do documento assinado por e-mail via Brevo API (`lib/email.ts`).
 *
 * A página de assinatura é pública (sem sessão), então a action não aceita destino nem textos do cliente:
 * só envia se o documento já tem assinatura registrada, para o e-mail cadastrado do responsável que
 * assinou, com nomes lidos do banco, e uma única vez por documento. Antes qualquer cliente podia mandar
 * e-mail com a marca da clínica para qualquer endereço e com qualquer texto (relay de phishing).
 */
export async function sendSignedDocumentEmail(params: {
  documentId: string;
}): Promise<{ success: boolean; error?: string; message?: string }> {
  if (isDemoDocument(params.documentId)) {
    return { success: false, error: "Documento de demonstração: nenhum e-mail é enviado." };
  }

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any;

  const { data: signature } = await db
    .from("document_signatures")
    .select("id, guardian_id, patient_id, signer_name, email_sent_to")
    .eq("document_id", params.documentId)
    .eq("status", "assinado")
    .order("signed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!signature) {
    return { success: false, error: "Este documento ainda não foi assinado." };
  }
  if (signature.email_sent_to) {
    return { success: false, error: `A cópia já foi enviada para ${maskEmail(signature.email_sent_to)}.` };
  }
  if (!signature.guardian_id) {
    return { success: false, error: "Não há e-mail cadastrado para o responsável. Peça à recepção para cadastrar." };
  }

  const { data: guardian } = await admin.from("guardians").select("email").eq("id", signature.guardian_id).maybeSingle();
  const emailTrimmed = (guardian?.email ?? "").trim().toLowerCase();
  if (!emailTrimmed || !emailTrimmed.includes("@")) {
    return { success: false, error: "Não há e-mail cadastrado para o responsável. Peça à recepção para cadastrar." };
  }

  const { data: patient } = await admin.from("patients").select("full_name").eq("id", signature.patient_id).maybeSingle();

  // Nomes vêm do banco, mas o do signatário foi digitado no navegador na hora de assinar: escapar e limitar.
  const esc = (v: string) =>
    String(v ?? "")
      .slice(0, 120)
      .replace(/[\r\n]+/g, " ")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const signerName = esc(signature.signer_name || "Responsável Legal");
  const patientName = esc(patient?.full_name || "Paciente");

  const title = `Comprovante de Assinatura Eletrônica — ${patientName}`;
  const nowFormatted = new Date().toLocaleString("pt-BR");

  const contentHtml = `
    <div style="font-family: Arial, sans-serif; color: #1e293b;">
      <p>Olá, <strong>${signerName}</strong>!</p>
      <p>Confirmamos o recebimento e o arquivamento da sua <strong>Assinatura Eletrônica</strong> no Prontuário Único Unificado da Clínica Faça Amigos.</p>
      
      <div style="background-color: #f1f5f9; padding: 16px; border-radius: 8px; border-left: 4px solid #16a34a; margin: 20px 0;">
        <h4 style="margin: 0 0 8px 0; color: #15803d;">Selo de Validação Jurídica</h4>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Paciente:</strong> ${patientName}</p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Assinado por:</strong> ${signerName}</p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Data e Hora:</strong> ${nowFormatted}</p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Autenticação:</strong> Código OTP via SMS/WhatsApp</p>
      </div>

      <p>Este documento possui validade legal conforme a Lei nº 14.063/2020 e a MP nº 2.200-2/2001 e já se encontra arquivado com total segurança na clínica.</p>
      <p>Caso precise de suporte, nossa equipe está à disposição no WhatsApp oficial da clínica.</p>
    </div>
  `;

  const html = renderBrandEmailHtml({
    title,
    preheader: `Cópia do documento assinado de ${patientName}`,
    contentHtml,
  });

  const result = await sendEmail({
    to: emailTrimmed,
    subject: `[FaçaAmigos] Documento Assinado — ${patientName}`,
    html,
  });

  if (!result.success) {
    return { success: false, error: result.error };
  }

  await db.from("document_signatures").update({ email_sent_to: emailTrimmed }).eq("id", signature.id);

  return {
    success: true,
    message: `Cópia enviada com sucesso para ${maskEmail(emailTrimmed)}!`,
  };
}
