import { resolvePlanPill, type InsuranceRowForPlan } from "@/lib/patient-plan-pure";
import { DAY_LIST_HIDDEN_STATUSES } from "@/lib/appointment-cancel-reasons";
import type { SupabaseServer } from "./home-catalog";
import type { TodaySession, GuardianContact } from "./today-agenda-types";

async function loadDayAppointments(supabase: SupabaseServer, dayStart: string, dayEnd: string) {
  // Nota: `appointments` tem duas FKs pra `profiles` (therapist_id e
  // cancelled_by) — o embed `profiles(...)` sem alias é ambíguo pro
  // PostgREST, então usamos `profiles!coluna`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: rawAppointments } = await (supabase as any)
    .from("appointments")
    .select(
      "id, starts_at, ends_at, status, room_id, patient_id, therapist_id, appointment_type_id, discipline, checkin_at, attendance_started_at, checkout_at, confirmed_at, cancelled_at, cancel_reason, auto_marked, authorization_id, is_provisional, is_evaluation, rooms(name), therapist:profiles!therapist_id(full_name), patients(full_name)",
    )
    .gte("starts_at", dayStart)
    .lt("starts_at", dayEnd)
    .order("starts_at", { ascending: true });

  return ((rawAppointments as any[]) ?? []).map((a: any) => ({
    id: a.id,
    startsAt: a.starts_at,
    endsAt: a.ends_at,
    status: a.status,
    roomId: a.room_id,
    patientId: a.patient_id,
    therapistId: a.therapist_id,
    appointmentTypeId: a.appointment_type_id,
    roomName: (a.rooms as { name: string } | null)?.name ?? "",
    discipline: a.discipline,
    therapistName: (a.therapist as { full_name: string } | null)?.full_name ?? "",
    patientName: (a.patients as { full_name: string } | null)?.full_name ?? "",
    checkinAt: a.checkin_at,
    attendanceStartedAt: a.attendance_started_at,
    checkoutAt: a.checkout_at,
    confirmedAt: a.confirmed_at,
    cancelledAt: a.cancelled_at,
    cancelReason: a.cancel_reason,
    autoMarked: a.auto_marked,
    authorizationId: a.authorization_id,
    isProvisional: a.is_provisional,
    isEvaluation: a.is_evaluation,
  }));
}

export type DayAppointment = Awaited<ReturnType<typeof loadDayAppointments>>[number];

// Indicador "registro pendente" (ícone de caneta na linha da sessão): só
// faz sentido pra sessões já realizadas. Uma única RPC em lote resolve
// "realizada + sem session_notes assinada" pra todas as sessões do dia
// de uma vez (evita 1 round-trip por sessão).
async function loadPendingNotes(supabase: SupabaseServer, appointments: DayAppointment[]) {
  const pendingNoteByAppointment = new Map<string, boolean>();
  const todaysRealizedIds = appointments.filter((a) => a.status === "realizada").map((a) => a.id);
  if (todaysRealizedIds.length) {
    const { data: pendingRows } = await supabase.rpc("session_notes_pending_status", {
      p_appointment_ids: todaysRealizedIds,
    });
    for (const row of pendingRows ?? []) {
      pendingNoteByAppointment.set(row.appointment_id, Boolean(row.is_pending));
    }
  }
  return pendingNoteByAppointment;
}

// Responsáveis (ícone de contato) por paciente com sessão hoje — só busca
// pros pacientes realmente listados, não a base inteira.
async function loadGuardiansByPatient(supabase: SupabaseServer, todaysPatientIds: string[]) {
  const { data: guardianRows } = todaysPatientIds.length
    ? await supabase
        .from("guardians")
        .select("patient_id, full_name, phone, relationship, is_emergency_contact")
        .in("patient_id", todaysPatientIds)
    : { data: [] as { patient_id: string; full_name: string; phone: string; relationship: string | null; is_emergency_contact: boolean }[] };

  const guardiansByPatient: Record<string, GuardianContact[]> = {};
  for (const g of guardianRows ?? []) {
    (guardiansByPatient[g.patient_id] ??= []).push({
      fullName: g.full_name,
      phone: g.phone,
      relationship: g.relationship,
      isEmergencyContact: g.is_emergency_contact,
    });
  }
  return guardiansByPatient;
}

// Convênios dos pacientes do dia pra exibir pílula colorida ao lado do nome
async function loadInsuranceByPatient(supabase: SupabaseServer, todaysPatientIds: string[]) {
  const { data: patientInsuranceRows } = todaysPatientIds.length
    ? await supabase
        .from("patient_insurance")
        .select("patient_id, is_private, insurers(name, badge_color)")
        .in("patient_id", todaysPatientIds)
    : { data: [] as any[] };

  const insuranceRowsByPatient = new Map<string, InsuranceRowForPlan[]>();
  for (const pi of patientInsuranceRows ?? []) {
    const list = insuranceRowsByPatient.get(pi.patient_id) ?? [];
    list.push(pi as InsuranceRowForPlan);
    insuranceRowsByPatient.set(pi.patient_id, list);
  }
  const insuranceByPatient = new Map<string, { name: string; color: string | null }>();
  for (const [patientId, rows] of insuranceRowsByPatient) {
    const pill = resolvePlanPill(rows);
    if (pill.name) insuranceByPatient.set(patientId, { name: pill.name, color: pill.color });
  }
  return insuranceByPatient;
}

function toTodaySession(
  a: DayAppointment,
  pendingNote: boolean,
  ins: { name: string; color: string | null } | undefined,
): TodaySession {
  return {
    id: a.id,
    patientId: a.patientId,
    therapistId: a.therapistId,
    roomId: a.roomId,
    appointmentTypeId: a.appointmentTypeId,
    patientName: a.patientName,
    discipline: a.discipline,
    therapistName: a.therapistName,
    roomName: a.roomName,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    status: a.status,
    checkinAt: a.checkinAt,
    attendanceStartedAt: a.attendanceStartedAt,
    checkoutAt: a.checkoutAt,
    autoMarked: a.autoMarked,
    pendingNote,
    authorizationId: a.authorizationId,
    isProvisional: a.isProvisional,
    isEvaluation: a.isEvaluation,
    insurerName: ins?.name ?? null,
    badgeColor: ins?.color ?? null,
  };
}

export async function loadDaySessions(supabase: SupabaseServer, dayStart: string, dayEnd: string) {
  const appointments = await loadDayAppointments(supabase, dayStart, dayEnd);
  const pendingNoteByAppointment = await loadPendingNotes(supabase, appointments);

  const todaysPatientIds = Array.from(new Set(appointments.map((a) => a.patientId)));
  const guardiansByPatient = await loadGuardiansByPatient(supabase, todaysPatientIds);
  const insuranceByPatient = await loadInsuranceByPatient(supabase, todaysPatientIds);

  const sessions: TodaySession[] = appointments
    .filter((a) => !DAY_LIST_HIDDEN_STATUSES.includes(a.status))
    .map((a) => toTodaySession(a, pendingNoteByAppointment.get(a.id) ?? false, insuranceByPatient.get(a.patientId)));

  return { appointments, sessions, guardiansByPatient };
}
