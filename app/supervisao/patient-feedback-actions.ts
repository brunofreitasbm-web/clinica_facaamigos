"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { zonedDateTimeToUtc } from "@/lib/timezone";
import { sendPatientFeedbackConfirmationNotification } from "@/lib/patient-feedback-confirmation";
import { findValidPsychologyAuthorizationId } from "@/lib/active-authorization";
import { releaseOfferForManualScheduling } from "@/lib/evaluation-offer";
import type { ActionResult } from "@/lib/action-result";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Devolutiva do paciente com os pais: Supervisão ou terapeuta marcado como Avaliador. */
async function requireSupervisor(supabase: Supa): Promise<ActionResult & { userId?: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada." };

  const { data: profile } = await supabase.from("profiles").select("role, is_evaluator").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "supervisor" || (profile?.role === "terapeuta" && profile.is_evaluator === true);
  if (!allowed) {
    return { success: false, error: "Apenas a Supervisão ou um Avaliador pode marcar devolutiva do paciente." };
  }
  return { success: true, userId: user.id };
}

/** Usado pelo botão para nem aparecer a quem não pode marcar devolutiva (ex.: Gestor). */
export async function canBookPatientFeedbackAction(): Promise<boolean> {
  const supabase = await createClient();
  const gate = await requireSupervisor(supabase);
  return gate.success;
}

export async function getActivePatientsForFeedbackAction(): Promise<
  { success: true; patients: { id: string; name: string }[] } | { success: false; error: string }
> {
  const supabase = await createClient();
  const gate = await requireSupervisor(supabase);
  if (!gate.success) return gate;

  // Admin: RLS do terapeuta só enxerga os próprios pacientes; o gate acima é a trava.
  const { data } = await createAdminClient()
    .from("patients")
    .select("id, full_name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["ativo", "pausado", "avaliacao"])
    .order("full_name");

  return { success: true, patients: (data ?? []).map((p) => ({ id: p.id, name: p.full_name })) };
}

/** Sala específica de avaliação (rooms.is_evaluation_room) — devolutiva sempre acontece lá. */
export async function getEvaluationRoomsForFeedbackAction(): Promise<
  { success: true; rooms: { id: string; name: string }[] } | { success: false; error: string }
> {
  const supabase = await createClient();
  const gate = await requireSupervisor(supabase);
  if (!gate.success) return gate;

  const { data } = await createAdminClient()
    .from("rooms")
    .select("id, name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("is_evaluation_room", true)
    .order("name");

  return { success: true, rooms: (data ?? []).map((r) => ({ id: r.id, name: r.name })) };
}

/** Papéis que podem ser escolhidos como terapeuta da devolutiva (profissionais ativos da clínica). */
const FEEDBACK_THERAPIST_ROLES = ["terapeuta", "supervisor"];

/** Profissionais ativos para o campo "Terapeuta": a Supervisão escolhe quem de fato conduz a devolutiva. */
export async function getTherapistsForFeedbackAction(): Promise<
  { success: true; therapists: { id: string; name: string }[] } | { success: false; error: string }
> {
  const supabase = await createClient();
  const gate = await requireSupervisor(supabase);
  if (!gate.success) return gate;

  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("active", true)
    .in("role", FEEDBACK_THERAPIST_ROLES)
    .order("full_name");

  return { success: true, therapists: (data ?? []).map((t) => ({ id: t.id, name: t.full_name })) };
}

/** Cadastra a devolutiva na agenda de 1ª avaliação e avisa a família na hora, com data/horário já definidos. */
export async function bookPatientFeedbackAction(params: {
  patientId: string;
  roomId: string;
  /** Terapeuta escolhido na tela: nunca é inferido de quem está logado (a supervisora só agenda). */
  therapistId: string;
  date: string;
  time: string;
  durationMinutes?: number;
}): Promise<ActionResult> {
  if (!params.patientId || !params.roomId || !params.therapistId || !params.date || !params.time) {
    return { success: false, error: "Selecione paciente, sala, terapeuta, data e hora antes de confirmar." };
  }

  const supabase = await createClient();
  const gate = await requireSupervisor(supabase);
  if (!gate.success) return gate;

  const admin = createAdminClient(); // RLS de appointments só deixa recepção/supervisor/gestor inserir; o gate acima é a trava.
  const { data: room } = await admin
    .from("rooms")
    .select("id")
    .eq("id", params.roomId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("is_evaluation_room", true)
    .maybeSingle();
  if (!room) {
    return { success: false, error: "Devolutiva só pode ser marcada na sala de avaliação." };
  }

  const { data: therapist } = await admin
    .from("profiles")
    .select("id")
    .eq("id", params.therapistId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("active", true)
    .in("role", FEEDBACK_THERAPIST_ROLES)
    .maybeSingle();
  if (!therapist) return { success: false, error: "Terapeuta não encontrado. Escolha outro na lista." };

  // Admin ignora a RLS: confirma aqui que o paciente é da clínica e está ativo.
  const { data: patient } = await admin
    .from("patients")
    .select("id")
    .eq("id", params.patientId)
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["ativo", "pausado", "avaliacao"])
    .maybeSingle();
  if (!patient) return { success: false, error: "Paciente não encontrado." };

  const release = await releaseOfferForManualScheduling(params.patientId, "devolutiva");
  if (!release.success) return { success: false, error: release.error };

  const durationMinutes = Math.min(Math.max(params.durationMinutes ?? 30, 15), 180);
  const startsAt = zonedDateTimeToUtc(params.date, params.time, CLINIC_TIMEZONE);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  // Consome sessão de Psicologia se houver guia vigente com saldo, mas nunca bloqueia sem guia.
  const psychologyAuthId = await findValidPsychologyAuthorizationId(admin, params.patientId, params.date);

  const { error } = await admin.from("appointments").insert({
    patient_id: params.patientId,
    therapist_id: params.therapistId,
    room_id: params.roomId,
    discipline: "devolutiva_paciente",
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    status: "confirmada",
    confirmed_at: new Date().toISOString(),
    authorization_id: psychologyAuthId,
    is_evaluation: false,
    is_family_meeting: false,
    is_patient_feedback: true,
    is_provisional: !psychologyAuthId,
  });

  if (error) {
    if (error.code === "23P01") {
      return { success: false, error: "Sala ou terapeuta já tem outro compromisso nesse horário. Escolha outro horário." };
    }
    return { success: false, error: "Não foi possível marcar a devolutiva." };
  }

  await sendPatientFeedbackConfirmationNotification({
    patientId: params.patientId,
    supervisorId: params.therapistId,
    roomId: params.roomId,
    date: params.date,
    time: params.time,
  });

  revalidatePath("/supervisao");
  return { success: true };
}
