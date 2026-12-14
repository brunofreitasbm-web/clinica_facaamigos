import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getWhatsAppTemplateForCategory, sendWhatsApp } from "@/lib/whatsapp";
import {
  isSendWindowOpen,
  selectNpsRetroEligible,
  type RetroGuardian,
  type RetroItem,
  type RetroOrigin,
  type RetroPatient,
  type RetroSkipped,
  type RetroSurvey,
} from "@/lib/nps-retroativo-pure";

export type NpsRetroPreview = {
  eligible: RetroItem[];
  skipped: RetroSkipped[];
  /** Template do WhatsApp configurado (TWILIO_NPS_RETRO_TEMPLATE_CONTENT_SID). */
  templateReady: boolean;
  /** Dentro do horário de envio (8h às 20h, Brasília). */
  windowOpen: boolean;
};

export type NpsRetroSendResult = {
  sent: number;
  failed: { patientId: string; patientName: string; reason: string }[];
  /** Ids ignorados porque deixaram de ser elegíveis (ex.: já responderam). */
  ignored: number;
  blocked?: "template" | "horario";
};

const firstName = (full: string | null | undefined, fallback: string) => (full ?? "").trim().split(/\s+/)[0] || fallback;

export async function listNpsRetroEligible(): Promise<NpsRetroPreview> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any;

  // Consultas independentes em paralelo; o filtro de clínica entra pela relação com patients.
  const [patientsRes, apptRes, anamRes, guardRes, surveyRes] = await Promise.all([
    db.from("patients").select("id, full_name, status").eq("clinic_id", DEV_CLINIC_ID),
    db
      .from("appointments")
      .select("id, patient_id, ends_at, patient:patients!inner(clinic_id)")
      .eq("is_evaluation", true)
      .eq("status", "realizada")
      .eq("patient.clinic_id", DEV_CLINIC_ID),
    db
      .from("anamneses")
      .select("patient_id, conducted_at, patient:patients!inner(clinic_id)")
      .eq("patient.clinic_id", DEV_CLINIC_ID),
    db
      .from("guardians")
      .select("id, patient_id, full_name, phone, is_financial, patient:patients!inner(clinic_id)")
      .eq("patient.clinic_id", DEV_CLINIC_ID),
    db
      .from("nps_surveys")
      .select("id, patient_id, responded_at, patient:patients!inner(clinic_id)")
      .eq("trigger_type", "evaluation")
      .eq("patient.clinic_id", DEV_CLINIC_ID)
      .order("dispatched_at", { ascending: false }),
  ]);

  for (const r of [patientsRes, apptRes, anamRes, guardRes, surveyRes]) {
    if (r.error) throw new Error(r.error.message);
  }

  const origins: RetroOrigin[] = [
    ...((apptRes.data ?? []) as { id: string; patient_id: string; ends_at: string }[]).map((a) => ({
      patient_id: a.patient_id,
      at: a.ends_at,
      kind: "avaliacao" as const,
      appointment_id: a.id,
    })),
    ...((anamRes.data ?? []) as { patient_id: string; conducted_at: string }[]).map((a) => ({
      patient_id: a.patient_id,
      at: a.conducted_at,
      kind: "anamnese" as const,
    })),
  ];

  const { eligible, skipped } = selectNpsRetroEligible({
    patients: (patientsRes.data ?? []) as RetroPatient[],
    guardians: (guardRes.data ?? []) as RetroGuardian[],
    origins,
    surveys: (surveyRes.data ?? []) as RetroSurvey[],
  });

  return {
    eligible,
    skipped,
    templateReady: Boolean(getWhatsAppTemplateForCategory("nps_retroativo")),
    windowOpen: isSendWindowOpen(new Date()),
  };
}

async function sendOne(item: RetroItem, contentSid: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any;
  const guardianName = firstName(item.guardianName, "Responsável");
  const childName = firstName(item.patientName, "seu filho");

  let createdId: string | null = null;
  if (item.tipo === "nunca") {
    const { data, error } = await db
      .from("nps_surveys")
      .insert({
        patient_id: item.patientId,
        guardian_id: item.guardianId,
        phone_number: item.phone,
        trigger_type: "evaluation",
        appointment_id: item.appointmentId,
      })
      .select("id")
      .single();
    if (error || !data) return { ok: false, reason: "Não foi possível registrar a pesquisa." };
    createdId = data.id;
  } else if (item.surveyId) {
    const { error } = await db
      .from("nps_surveys")
      .update({ dispatched_at: new Date().toISOString(), guardian_id: item.guardianId, phone_number: item.phone })
      .eq("id", item.surveyId)
      .is("responded_at", null);
    if (error) return { ok: false, reason: "Não foi possível atualizar a pesquisa." };
  }

  const result = await sendWhatsApp({
    to: item.phone,
    message: `Olá, ${guardianName}! Esta pesquisa vai direto para a direção do FaçaAmigos. Como você avalia o espaço da clínica? Responda de 1 a 5.`,
    contentSid,
    contentVariables: { "1": guardianName, "2": childName },
  });

  if (!result.success) {
    // Linha nova sem mensagem enviada: remove, para permitir nova tentativa sem ficar "reenvio".
    if (createdId) await db.from("nps_surveys").delete().eq("id", createdId);
    return { ok: false, reason: result.error || "O WhatsApp recusou o envio." };
  }
  return { ok: true };
}

/**
 * Envia a pesquisa às famílias escolhidas. Reconfere a elegibilidade no servidor:
 * a lista que veio da tela nunca é confiada (alguém pode ter respondido nesse meio tempo).
 * Chamada em lotes pequenos pela tela, para dar progresso e não estourar o tempo da função.
 */
export async function sendNpsRetroativo(patientIds: string[]): Promise<NpsRetroSendResult> {
  const contentSid = getWhatsAppTemplateForCategory("nps_retroativo");
  if (!contentSid) return { sent: 0, failed: [], ignored: patientIds.length, blocked: "template" };
  if (!isSendWindowOpen(new Date())) return { sent: 0, failed: [], ignored: patientIds.length, blocked: "horario" };

  const { eligible } = await listNpsRetroEligible();
  const wanted = new Set(patientIds);
  const items = eligible.filter((i) => wanted.has(i.patientId));

  const out: NpsRetroSendResult = { sent: 0, failed: [], ignored: patientIds.length - items.length };
  const CONCURRENCY = 4;
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    const chunk = items.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map((it) => sendOne(it, contentSid)));
    results.forEach((r, idx) => {
      if (r.ok) out.sent += 1;
      else out.failed.push({ patientId: chunk[idx].patientId, patientName: chunk[idx].patientName, reason: r.reason });
    });
  }
  return out;
}
