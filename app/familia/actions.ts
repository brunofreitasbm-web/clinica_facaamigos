"use server";

import { CLINIC_DOCUMENTS_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireGuardian } from "@/lib/require-guardian";
import { ABSENCE_REASON_CATEGORIES } from "@/lib/absence-reasons";
import { sanitizeFileName } from "@/lib/file-name";
import { DOCUMENT_UPLOAD_MIMES, IMAGE_UPLOAD_MIMES, sniffAllowed } from "@/lib/upload-bytes";
import { currentSurveyPeriod, currentMonthlyNpsPeriod } from "@/lib/survey-period";
import { FEEDBACK_CATEGORIES, FEEDBACK_RATING_VALUES, type FeedbackRatingValue } from "@/lib/family-feedback";
import { MAX_CHAT_ATTACHMENT_BYTES, normalizePortalChatSubject } from "@/lib/portal-chat-subjects";
import { isValidDocumentRequestType } from "@/lib/document-requests-pure";
import type { ActionResult } from "@/lib/action-result";

type UrlResult = { success: true; url: string } | { success: false; error: string };

// Mesmo teto usado em app/recepcao/pacientes/[id]/documents-actions.ts (PRD §11).
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/**
 * "Fale com a Coordenação" (Familia.dc.html) — grava uma mensagem de
 * responsável para a clínica. A RLS de `messages` (messages_write,
 * 20260904000014_final_review_fixes.sql) é o portão real: só aceita o
 * insert se `has_patient_access(patient_id, array['responsavel'])` for
 * verdadeiro pro usuário logado, então não precisamos revalidar o vínculo
 * aqui — só formatar o INSERT com os valores certos do enum.
 *
 * channel/direction seguem o CHECK constraint de
 * supabase/migrations/20260904000012_audit_and_messages.sql:
 *   channel in ('whatsapp','portal'); direction in ('outbound','inbound').
 * 'outbound' já é usado pelas notificações que a clínica manda pro portal
 * (ex.: 20260904000019_reassessment_alerts.sql); uma mensagem que a família
 * está mandando PRA clínica é o sentido contrário: 'inbound'.
 */
async function resolvePatientSupervisorId(patientId: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data: plan } = await admin
      .from("treatment_plans")
      .select("approved_by")
      .eq("patient_id", patientId)
      .not("approved_by", "is", null)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!plan?.approved_by) return null;
    const { data: prof } = await admin
      .from("profiles")
      .select("id, role")
      .eq("id", plan.approved_by)
      .maybeSingle();
    return prof?.role === "supervisor" ? prof.id : null;
  } catch {
    return null;
  }
}

function validatePortalMessageText(trimmed: string, hasAttachment: boolean): string | null {
  if (!trimmed) {
    return hasAttachment ? null : "Escreva uma mensagem válida de pelo menos 3 caracteres.";
  }
  if (!hasAttachment && trimmed.length < 3) {
    return "Escreva uma mensagem válida de pelo menos 3 caracteres.";
  }
  if (trimmed.length > 2000) {
    return "Mensagem muito longa.";
  }
  const hasSingleCharFlood = /^(.)\1{4,}$/i.test(trimmed);
  const hasPatternFlood = /^(.{1,4})\1{4,}$/i.test(trimmed);
  const hasNoCoherentWords = !/[a-zA-Z0-9áàâãéèêíïóôõöúçñÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇÑ]/i.test(trimmed);
  if (hasSingleCharFlood || hasPatternFlood || hasNoCoherentWords) {
    return "A mensagem inserida parece inválida. Por favor, digite um texto legível.";
  }
  return null;
}

export async function sendCoordinationMessage(
  patientId: string,
  guardianId: string | null,
  body: string,
  subjectRaw?: string | null,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const trimmed = body.trim();
  const validationError = validatePortalMessageText(trimmed, false);
  if (validationError) return { success: false, error: validationError };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const subject = normalizePortalChatSubject(subjectRaw);
  const assignedSupervisorId = await resolvePatientSupervisorId(patientId);

  const { error } = await (supabase as any).from("messages").insert({
    patient_id: patientId,
    guardian_id: guardianId,
    channel: "portal",
    direction: "inbound",
    body: trimmed,
    subject,
    assigned_supervisor_id: assignedSupervisorId,
    sent_at: new Date().toISOString(),
  });

  if (error) {
    return {
      success: false,
      error: "Não foi possível enviar a mensagem. Tente de novo.",
    };
  }

  revalidatePath("/familia");
  return { success: true };
}

/** Envia mensagem para a Coordenação/Supervisão com assunto e anexo opcional (imagem ou PDF até 10 MB). */
export async function sendCoordinationMessageForm(
  patientId: string,
  guardianId: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const trimmed = String(formData.get("body") ?? "").trim();
  const subject = normalizePortalChatSubject(String(formData.get("subject") ?? ""));
  const file = formData.get("attachment");
  const hasFile = file instanceof File && file.size > 0;

  const validationError = validatePortalMessageText(trimmed, hasFile);
  if (validationError) return { success: false, error: validationError };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  let attachmentPath: string | null = null;
  let attachmentMime: string | null = null;

  if (hasFile) {
    const { data: guardianLink } = await supabase
      .from("guardians")
      .select("id")
      .eq("patient_id", patientId)
      .eq("profile_id", user.id)
      .maybeSingle();
    if (!guardianLink) {
      return { success: false, error: "Sem permissão para enviar anexos para esta criança." };
    }
    if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
      return { success: false, error: "O anexo deve ter no máximo 10 MB." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const allowed = sniffAllowed(bytes, new Set([...IMAGE_UPLOAD_MIMES, ...DOCUMENT_UPLOAD_MIMES]));
    if (!allowed) {
      return { success: false, error: "Formato não aceito. Envie foto (JPG, PNG, WebP) ou PDF." };
    }
    const safeName = sanitizeFileName(file.name || `anexo.${allowed.ext}`);
    const storagePath = `portal-chat/${patientId}/${randomUUID()}-${safeName}`;
    const admin = createAdminClient();
    const { error: uploadError } = await admin.storage
      .from(CLINIC_DOCUMENTS_BUCKET)
      .upload(storagePath, bytes, { contentType: allowed.mime, upsert: false });
    if (uploadError) {
      return { success: false, error: "Não foi possível enviar o anexo. Tente novamente." };
    }
    attachmentPath = storagePath;
    attachmentMime = allowed.mime;
  }

  const assignedSupervisorId = await resolvePatientSupervisorId(patientId);
  const { error } = await (supabase as any).from("messages").insert({
    patient_id: patientId,
    guardian_id: guardianId,
    channel: "portal",
    direction: "inbound",
    body: trimmed || null,
    subject,
    assigned_supervisor_id: assignedSupervisorId,
    attachment_storage_path: attachmentPath,
    attachment_mime_type: attachmentMime,
    sent_at: new Date().toISOString(),
  });

  if (error) {
    return { success: false, error: "Não foi possível enviar a mensagem. Tente de novo." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/** Marca respostas da Supervisão como lidas pela família no canal portal. */
export async function markPortalMessagesRead(patientId: string): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };
  const supabase = await createClient();
  const { error } = await (supabase as any).rpc("mark_family_portal_messages_read", {
    p_patient_id: patientId,
  });
  if (error) return { success: false, error: "Não foi possível marcar como lido." };
  revalidatePath("/familia");
  return { success: true };
}

const RATING_VALUES = ["ruim", "regular", "bom", "otimo"] as const;

/**
 * Questionário trimestral (§9.7: "NPS + perguntas sobre recepção e
 * terapeuta"). Período é sempre o calculado no servidor (currentSurveyPeriod),
 * nunca o que vier do formulário — a constraint única
 * (patient_id, guardian_id, period, migration 20260904000031) é o que
 * garante uma resposta por trimestre, mas só faz sentido se o período for
 * confiável.
 */
export async function submitSurvey(
  patientId: string,
  guardianId: string,
  formData: FormData,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const npsRaw = formData.get("nps_score");
  const npsScore = Number(npsRaw);
  if (!Number.isInteger(npsScore) || npsScore < 0 || npsScore > 10) {
    return { success: false, error: "Selecione uma nota de 0 a 10." };
  }

  const recepcaoRating = String(formData.get("recepcao_rating") ?? "");
  const terapeutaRating = String(formData.get("terapeuta_rating") ?? "");
  if (!RATING_VALUES.includes(recepcaoRating as (typeof RATING_VALUES)[number])) {
    return { success: false, error: "Avalie a recepção." };
  }
  if (!RATING_VALUES.includes(terapeutaRating as (typeof RATING_VALUES)[number])) {
    return { success: false, error: "Avalie o terapeuta." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { error } = await supabase.from("survey_responses").insert({
    patient_id: patientId,
    guardian_id: guardianId,
    period: currentSurveyPeriod(),
    nps_score: npsScore,
    answers: { recepcao: recepcaoRating, terapeuta: terapeutaRating },
  });

  if (error) {
    if (error.code === "23505") {
      return { success: false, error: "Você já respondeu a pesquisa deste trimestre." };
    }
    return { success: false, error: "Não foi possível enviar sua resposta. Tente de novo." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * NPS Externo (evento/mensal) — disparado por /api/twilio/nps/trigger e
 * /api/twilio/nps-mensal/trigger, mas nunca mais enviado nem respondido via
 * WhatsApp: só aparece pendente no portal (app/familia/page.tsx) e é
 * respondido aqui, delegando pra `submit_nps_response` (security definer,
 * 20260908030000_nps_externo_portal_only.sql), que valida posse, faixa de
 * nota por trigger_type e impede responder duas vezes.
 */
export async function submitNpsResponse(
  surveyId: string,
  score: number,
  feedback: string,
  scoreEquipe?: number,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // Pesquisa de espaço e equipe: `score` é a nota do espaço e `scoreEquipe` a da equipe.
  let { error } = await (supabase as any).rpc("submit_nps_response", {
    p_survey_id: surveyId,
    p_score: score,
    p_feedback: feedback.trim() || undefined,
    ...(scoreEquipe != null ? { p_score_equipe: scoreEquipe } : {}),
  });

  // Banco ainda sem a versão de duas notas (migration pendente): grava a média na função antiga.
  if (error && scoreEquipe != null && (error.code === "PGRST202" || /could not find the function/i.test(error.message ?? ""))) {
    ({ error } = await (supabase as any).rpc("submit_nps_response", {
      p_survey_id: surveyId,
      p_score: Math.round((score + scoreEquipe) / 2),
      p_feedback: feedback.trim() || undefined,
    }));
  }

  if (error) {
    return { success: false, error: error.message || "Não foi possível enviar sua resposta." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * NPS (0 a 10) da tela "Avalie". Reaproveita o NPS mensal (nps_surveys.trigger_type = 'mensal'): no máximo
 * 1 por criança por mês. Se o disparo do mês já existe e está sem resposta, responde ele; se ainda não existe,
 * cria a linha (só o admin client insere em nps_surveys) e responde pela mesma RPC, que confere a posse do
 * responsável. Mês já respondido devolve um aviso em vez de gravar de novo.
 */
export async function submitAvalieNps(patientId: string, score: number, feedback: string): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  if (!Number.isInteger(score) || score < 0 || score > 10) {
    return { success: false, error: "Escolha uma nota de 0 a 10." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const { data: guardian } = await supabase
    .from("guardians")
    .select("id, phone")
    .eq("patient_id", patientId)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (!guardian) return { success: false, error: "Não encontramos seu vínculo de responsável para esta criança." };

  const period = currentMonthlyNpsPeriod();
  const db = supabase as any;
  const { data: existing } = await db
    .from("nps_surveys")
    .select("id, responded_at, guardian_id")
    .eq("patient_id", patientId)
    .eq("trigger_type", "mensal")
    .eq("period", period)
    .maybeSingle();

  let surveyId: string | null = existing?.id ?? null;
  if (existing) {
    if (existing.responded_at) return { success: false, error: "Você já respondeu o NPS deste mês. Obrigado!" };
    if (existing.guardian_id !== guardian.id) {
      return { success: false, error: "O NPS deste mês já foi aberto por outro responsável." };
    }
  } else {
    const { data: created, error: insertError } = await (createAdminClient() as any)
      .from("nps_surveys")
      .insert({
        patient_id: patientId,
        guardian_id: guardian.id,
        phone_number: guardian.phone,
        trigger_type: "mensal",
        period,
      })
      .select("id")
      .single();
    if (insertError || !created) return { success: false, error: "Não foi possível registrar sua resposta. Tente de novo." };
    surveyId = created.id;
  }

  const { error } = await db.rpc("submit_nps_response", {
    p_survey_id: surveyId,
    p_score: score,
    p_feedback: feedback.trim() || undefined,
  });
  if (error) return { success: false, error: error.message || "Não foi possível enviar sua resposta." };

  revalidatePath("/familia/avalie");
  revalidatePath("/familia");
  return { success: true };
}

/**
 * "Avalie" (app/familia/avalie) — diferente da pesquisa trimestral acima
 * (survey_responses, 1 resposta/trimestre): página sempre disponível, sem
 * limite de periodicidade, gravada em `family_feedback`. Até 4 categorias
 * fixas (FEEDBACK_CATEGORIES) + texto livre de críticas ou sugestões.
 */
export async function submitFamilyFeedback(
  patientId: string,
  guardianId: string,
  formData: FormData,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const categoryRatings: Record<string, FeedbackRatingValue> = {};
  for (const cat of FEEDBACK_CATEGORIES) {
    const raw = formData.get(`rating_${cat.key}`);
    if (raw == null || raw === "") continue;
    if (!FEEDBACK_RATING_VALUES.includes(raw as FeedbackRatingValue)) {
      return { success: false, error: "Avaliação inválida." };
    }
    categoryRatings[cat.key] = raw as FeedbackRatingValue;
  }
  if (Object.keys(categoryRatings).length === 0) {
    return { success: false, error: "Avalie pelo menos uma categoria." };
  }

  const comments = String(formData.get("comments") ?? "").trim().slice(0, 2000);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { error } = await supabase.from("family_feedback").insert({
    patient_id: patientId,
    guardian_id: guardianId,
    category_ratings: categoryRatings,
    comments: comments || null,
  });

  if (error) {
    return { success: false, error: "Não foi possível enviar sua avaliação. Tente de novo." };
  }

  revalidatePath("/familia/avalie");
  return { success: true };
}

/**
 * "Informar Falta" (PRD §5) — o responsável avisa que a criança não vai
 * numa sessão futura. Categoria 'doenca' OU anexo (atestado/comprovante) já
 * aprova automaticamente e marca a sessão como falta justificada (trigger
 * absence_report_apply, 20260904000023_absence_reports.sql); as demais
 * categorias sem anexo ficam 'em_analise' até a recepção decidir
 * (app/recepcao/pacientes/[id]/absence-actions.ts).
 *
 * Upload ANTES do insert (ordem invertida em relação a
 * documents-actions.ts/getFamilyDocumentUrl): como o trigger já aprova e
 * muda o status da sessão assim que a linha existe com
 * attachment_storage_path preenchido, o arquivo precisa estar de fato no
 * bucket antes de criar a linha — senão a sessão viraria "falta
 * justificada" com um anexo que não existe.
 */
export async function reportAbsence(appointmentId: string, formData: FormData): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const reasonCategory = String(formData.get("reason_category") ?? "");
  const reasonText = String(formData.get("reason_text") ?? "").trim();
  const file = formData.get("attachment");

  if (!ABSENCE_REASON_CATEGORIES.some((c) => c.value === reasonCategory)) {
    return { success: false, error: "Selecione um motivo." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // A sessão precisa ser deste responsável ANTES de qualquer escrita com service_role no storage
  // (a RLS do INSERT em absence_reports só roda depois do upload).
  const { data: ownAppointment } = await supabase.from("appointments").select("id").eq("id", appointmentId).maybeSingle();
  if (!ownAppointment) {
    return { success: false, error: "Não foi possível registrar a falta. Verifique se esta sessão é sua." };
  }

  const hasFile = file instanceof File && file.size > 0;
  if (hasFile && (file as File).size > MAX_FILE_BYTES) {
    return { success: false, error: "Arquivo maior que 25MB." };
  }

  // Tipo real pelos bytes (o `accept` do input e o `file.type` são do cliente).
  let absenceBytes: ArrayBuffer | null = null;
  let absenceSniffed: ReturnType<typeof sniffAllowed> = null;
  if (hasFile) {
    absenceBytes = await (file as File).arrayBuffer();
    absenceSniffed = sniffAllowed(new Uint8Array(absenceBytes), DOCUMENT_UPLOAD_MIMES);
    if (!absenceSniffed) {
      return { success: false, error: "Formato não suportado — anexe PDF, JPG, PNG, WEBP ou HEIC." };
    }
  }

  const reportId = randomUUID();
  let storagePath: string | null = null;

  if (hasFile && absenceBytes && absenceSniffed) {
    let admin;
    try {
      admin = createAdminClient();
    } catch {
      return {
        success: false,
        error: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada — avise o time técnico.",
      };
    }

    storagePath = `${appointmentId}/${reportId}-${sanitizeFileName((file as File).name, { ext: absenceSniffed.ext })}`;
    const { error: uploadError } = await admin.storage
      .from("absence-attachments")
      .upload(storagePath, absenceBytes, {
        contentType: absenceSniffed.mime,
        upsert: false,
      });

    if (uploadError) {
      return { success: false, error: "Não foi possível enviar o anexo. Tente de novo." };
    }
  }

  // RLS (absence_reports_insert) é o portão real: só aceita se
  // has_patient_access(patient_id, array['responsavel']) for verdadeiro pro
  // usuário logado via o appointment informado.
  const { error: insertError } = await supabase.from("absence_reports").insert({
    id: reportId,
    appointment_id: appointmentId,
    reported_by: user.id,
    reason_category: reasonCategory,
    reason_text: reasonText || null,
    attachment_storage_path: storagePath,
  });

  if (insertError) {
    return {
      success: false,
      error: "Não foi possível registrar a falta. Verifique se esta sessão é sua.",
    };
  }

  // Sem WhatsApp aqui: quem acabou de avisar a falta pelo portal não precisa de uma mensagem
  // dizendo que a clínica "sente a ausência". O aviso único sai quando a recepção aprova o
  // chamado (app/recepcao/pacientes/[id]/absence-actions.ts).

  revalidatePath("/familia");
  return { success: true };
}

/**
 * Aceite do Termo de Consentimento LGPD (PRD §3.9) — grava
 * guardians.lgpd_consent_at pra este responsável via RPC security definer
 * (accept_family_lgpd_consent, 20260906000022); a função só toca a própria
 * linha do responsável logado (profile_id = auth.uid()), então não precisa
 * de nenhum id de guardian aqui.
 */
export async function acceptLgpdConsent(): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { error } = await supabase.rpc("accept_family_lgpd_consent");
  if (error) {
    return { success: false, error: "Não foi possível registrar o aceite. Tente de novo." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * Consentimento de uso de imagem/comunicação (PRD §3.9) — a revogação
 * bloqueia de fato o envio de fotos/vídeos pelo terapeuta (trigger
 * trg_feed_media_image_consent, 20260906000022), não é só um rótulo na
 * tela. Mesmo padrão de RPC security definer do aceite de LGPD acima.
 */
export async function setImageConsent(consent: boolean): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { error } = await supabase.rpc("set_family_image_consent", { p_consent: consent });
  if (error) {
    return { success: false, error: "Não foi possível salvar sua escolha. Tente de novo." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * "Pedir remarcação" (PRD §3.4) — o responsável descreve em texto livre o
 * pedido (ex.: "remarcar a sessão do dia 15 para o dia 20"); a
 * reschedule_requests_insert (RLS, 20260906000019) é o portão real, e o
 * trigger reschedule_request_log_message grava a mesma mensagem em
 * `messages` pro histórico — nada disso precisa ser feito aqui, a Server
 * Action só valida entrada e formata o insert.
 */
export async function requestReschedule(appointmentId: string, message: string): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const trimmed = message.trim();
  if (!trimmed) {
    return { success: false, error: "Descreva o que você gostaria de remarcar." };
  }
  if (trimmed.length > 1000) {
    return { success: false, error: "Mensagem muito longa." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { error } = await supabase.from("reschedule_requests").insert({
    appointment_id: appointmentId,
    requested_by: user.id,
    message: trimmed,
  });

  if (error) {
    return {
      success: false,
      error: "Não foi possível enviar o pedido. Verifique se esta sessão é sua.",
    };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * "Enviar documento" (PRD §3.6) — carteirinha atualizada, pedido médico
 * novo, comprovante de residência etc. Categoria sempre 'familia_envio'
 * (documents_write_family, 20260906000020) e shared_with_family sempre
 * false: quem decide reexibir o documento pra família depois de conferido é
 * a recepção/terapeuta, não o próprio upload. Mesma ordem de operações de
 * uploadDocument (app/recepcao/pacientes/[id]/documents-actions.ts): insert
 * primeiro com o client de sessão (RLS decide), Storage depois com o client
 * admin, com rollback se o upload falhar.
 */
export async function uploadFamilyDocument(patientId: string, formData: FormData): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const file = formData.get("file");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);

  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione um arquivo." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { success: false, error: "Arquivo maior que 25MB." };
  }

  // Tipo real pelos bytes; a extensão do path (única fonte de tipo de
  // `documents`) e o content-type saem daqui, não do que o cliente declarou.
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

  const documentId = randomUUID();
  const storagePath = `${patientId}/family_uploads/${documentId}-${sanitizeFileName(file.name, { ext: sniffed.ext })}`;

  const { error: insertError } = await supabase.from("documents").insert({
    id: documentId,
    patient_id: patientId,
    category: "familia_envio",
    storage_path: storagePath,
    uploaded_by: user.id,
    shared_with_family: false,
    note: note || null,
  });

  if (insertError) {
    return {
      success: false,
      error: "Não foi possível registrar o envio. Verifique se esta criança é sua.",
    };
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    // Sem admin client não há como reverter o insert (documents não tem
    // policy de DELETE pra nenhum papel) — mesma limitação documentada em
    // rollbackInsertedDocument (documents-actions.ts); a linha órfã fica
    // pra limpeza manual, o erro principal já é reportado ao usuário.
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
    await admin.from("documents").delete().eq("id", documentId);
    return { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." };
  }

  // Cadastro assistido por IA (20260907000001_registration_drafts.sql):
  // anexa este envio a um rascunho de extração — reusa o arquivo que acabou
  // de subir (sem duplicar bytes) e deixa o cron extrair os dados pra a
  // recepção só validar. Best-effort: se falhar, o documento já está salvo
  // em 'familia_envio' normalmente, só não ganha o atalho de dados
  // pré-preenchidos.
  try {
    const { attachPortalUploadToDraft } = await import("@/lib/registration-drafts-ingest");
    await attachPortalUploadToDraft({
      patientId,
      submittedBy: user.id,
      storagePath,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      originalName: file.name,
      documentId,
    });
  } catch (err) {
    console.error("[Family Upload] Falha ao anexar ao rascunho de cadastro assistido:", err);
  }

  revalidatePath("/familia");
  return { success: true };
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/**
 * "Mural da Família" — a família envia uma foto atual da criança pra compor
 * o mural físico da recepção e ajudar a equipe a reconhecer a criança
 * presencialmente (photo_storage_path/photo_updated_at, migration
 * 20260913260000_patient_photo_wall.sql). Caminho fixo `${patientId}/photo`
 * com upsert:true — um reenvio substitui a foto anterior no mesmo objeto do
 * bucket, sem deixar arquivo órfão pra cada troca de foto.
 *
 * set_patient_photo é uma função security definer (não um UPDATE direto em
 * `patients` pelo client de sessão) porque RLS comum não restringe QUAIS
 * colunas um UPDATE altera — mesmo padrão de acceptLgpdConsent/
 * setImageConsent acima: o responsável só pode tocar a própria foto, nunca
 * outro campo do cadastro.
 */
export async function uploadPatientPhoto(patientId: string, formData: FormData): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const file = formData.get("photo");

  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Selecione uma foto." };
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return { success: false, error: "Imagem maior que 8MB." };
  }
  // Tipo real pelos bytes: o path é fixo (sem extensão), então o content-type
  // gravado no objeto é a única indicação de formato — vem do conteúdo.
  const photoBytes = await file.arrayBuffer();
  const photoSniffed = sniffAllowed(new Uint8Array(photoBytes), IMAGE_UPLOAD_MIMES);
  if (!photoSniffed || photoSniffed.mime === "image/gif") {
    return { success: false, error: "Envie um arquivo de imagem (JPG, PNG ou WEBP)." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  // O upload abaixo usa service_role com upsert:true no caminho fixo da criança: sem conferir o vínculo
  // ANTES, qualquer login trocaria a foto de qualquer paciente (o set_patient_photo só barra depois).
  const { data: guardianLink } = await supabase
    .from("guardians")
    .select("id")
    .eq("patient_id", patientId)
    .eq("profile_id", gate.userId)
    .maybeSingle();
  if (!guardianLink) {
    return { success: false, error: "Verifique se esta criança é sua e tente de novo." };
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

  const storagePath = `${patientId}/photo`;
  const { error: uploadError } = await admin.storage
    .from("patient-photos")
    .upload(storagePath, photoBytes, {
      contentType: photoSniffed.mime,
      upsert: true,
    });

  if (uploadError) {
    return { success: false, error: "Não foi possível enviar a foto. Tente de novo." };
  }

  // set_patient_photo já confere has_patient_access(patient_id,
  // ['responsavel']) internamente — se o usuário não for responsável deste
  // paciente, a foto fica no bucket mas nenhuma linha de `patients` é
  // atualizada, então nunca aparece pra ninguém.
  const { error: rpcError } = await supabase.rpc("set_patient_photo", {
    p_patient_id: patientId,
    p_storage_path: storagePath,
  });

  if (rpcError) {
    return { success: false, error: "Verifique se esta criança é sua e tente de novo." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/**
 * Link assinado de um documento liberado à família. Mesmo padrão de
 * app/recepcao/pacientes/[id]/documents-actions.ts (getDocumentUrl), mas
 * mantido como cópia dentro de app/familia/** (ao invés de importar do
 * outro screen) — telas concorrentes não devem compartilhar arquivo de
 * Server Action entre si por causa de trabalho paralelo de outro agente.
 * A RLS de `documents` (documents_read) já garante que um responsável só
 * enxerga a linha se shared_with_family=true; o SELECT abaixo é o portão
 * real, o filtro é só defensivo/documentação.
 */
export async function getFamilyDocumentUrl(documentId: string): Promise<UrlResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  if (!documentId) return { success: false, error: "Documento inválido." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sessão expirada. Faça login de novo." };
  }

  const { data: doc } = await supabase
    .from("documents")
    .select("id, storage_path, shared_with_family, patients(clinic_id)")
    .eq("id", documentId)
    .eq("shared_with_family", true)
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

  // Log de acesso — mesma exigência do PRD §9.5/§11 já aplicada no download
  // pela recepção/prontuário.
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

/** Alterna reação (heart/clap) em um post do Mural da Família e marca como visto. */
export async function toggleFeedPostReaction(
  postId: string,
  reaction: "heart" | "clap",
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada. Faça login de novo." };

  const db = supabase as any;
  const { data: existing } = await db
    .from("feed_post_reactions")
    .select("id, reaction")
    .eq("post_id", postId)
    .eq("profile_id", user.id)
    .maybeSingle();

  if (existing?.reaction === reaction) {
    const { error } = await db.from("feed_post_reactions").delete().eq("id", existing.id);
    if (error) return { success: false, error: "Não foi possível atualizar sua reação." };
  } else if (existing) {
    const { error } = await db.from("feed_post_reactions").update({ reaction }).eq("id", existing.id);
    if (error) return { success: false, error: "Não foi possível atualizar sua reação." };
  } else {
    const { error } = await db
      .from("feed_post_reactions")
      .insert({ post_id: postId, profile_id: user.id, reaction });
    if (error) return { success: false, error: "Não foi possível salvar sua reação." };
  }

  await db
    .from("feed_post_reads")
    .upsert({ post_id: postId, profile_id: user.id }, { onConflict: "post_id,profile_id", ignoreDuplicates: true });

  revalidatePath("/familia");
  return { success: true };
}

/** Registra confirmação de leitura de um post do Mural pela família. */
export async function markFeedPostRead(postId: string): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { error } = await (supabase as any)
    .from("feed_post_reads")
    .upsert({ post_id: postId, profile_id: user.id }, { onConflict: "post_id,profile_id", ignoreDuplicates: true });

  if (error) return { success: false, error: "Não foi possível marcar como visto." };
  return { success: true };
}

/** Confirma presença em reunião com a supervisão ou devolutiva via RPC existente `confirm_attendance`. */
export async function confirmFamilyAppointment(appointmentId: string): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_attendance", { p_appointment_id: appointmentId });
  if (error) {
    return { success: false, error: error.message || "Não foi possível confirmar presença." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/** Marca ou desmarca uma orientação da equipe como realizada em casa (Home Program). */
export async function toggleGuidanceCheckin(
  patientId: string,
  guardianId: string,
  appointmentId: string,
  guidanceKey: string,
  checked: boolean,
  note?: string,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();
  const db = supabase as any;

  if (!checked) {
    const { error } = await db
      .from("family_guidance_checkins")
      .delete()
      .eq("appointment_id", appointmentId)
      .eq("guardian_id", guardianId)
      .eq("guidance_key", guidanceKey);
    if (error) return { success: false, error: "Não foi possível atualizar a atividade." };
  } else {
    const { error } = await db.from("family_guidance_checkins").upsert(
      {
        appointment_id: appointmentId,
        patient_id: patientId,
        guardian_id: guardianId,
        guidance_key: guidanceKey,
        note: note?.slice(0, 240) ?? null,
        completed_at: new Date().toISOString(),
      },
      { onConflict: "appointment_id,guardian_id,guidance_key" },
    );
    if (error) return { success: false, error: "Não foi possível salvar a atividade." };
  }

  revalidatePath("/familia");
  return { success: true };
}

/** Cria uma solicitação de declaração ou relatório pela família. */
export async function createFamilyDocumentRequest(
  patientId: string,
  guardianId: string,
  requestType: string,
  note: string,
): Promise<ActionResult> {
  const gate = await requireGuardian();
  if (!gate.ok) return { success: false, error: gate.error };

  if (!isValidDocumentRequestType(requestType)) {
    return { success: false, error: "Escolha um tipo de documento válido." };
  }
  const trimmedNote = note.trim();
  if (trimmedNote.length > 500) {
    return { success: false, error: "Observação muito longa (máximo 500 caracteres)." };
  }

  const supabase = await createClient();
  const { data: patient } = await supabase
    .from("patients")
    .select("clinic_id")
    .eq("id", patientId)
    .maybeSingle();

  if (!patient?.clinic_id) {
    return { success: false, error: "Paciente não encontrado." };
  }

  const { error } = await (supabase as any).from("family_document_requests").insert({
    clinic_id: patient.clinic_id,
    patient_id: patientId,
    guardian_id: guardianId,
    request_type: requestType,
    note: trimmedNote || null,
    status: "solicitado",
  });

  if (error) {
    return { success: false, error: "Não foi possível enviar sua solicitação. Tente de novo." };
  }

  revalidatePath("/familia");
  revalidatePath("/supervisao");
  return { success: true };
}
