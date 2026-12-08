import { NON_OCCURRED_STATUSES } from "@/lib/appointment-visibility";
import type { Supa } from "@/lib/supa";
import type { LiveWindows, PeriodRange } from "./periodo";

// PostgREST corta em 1000 linhas por resposta; pagina até esgotar para o
// índice de check-ins nunca ficar truncado conforme a clínica cresce.
async function fetchAppointmentHistory(
  supabase: Supa,
  clinicId: string,
): Promise<{ patient_id: string; status: string; checkin_at: string | null }[]> {
  const PAGE = 1000;
  const rows: { patient_id: string; status: string; checkin_at: string | null }[] = [];
  for (let from = 0; from < 100_000; from += PAGE) {
    const { data, error } = await supabase
      .from("appointments")
      .select("patient_id, status, checkin_at, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    for (const r of data) rows.push({ patient_id: r.patient_id, status: r.status, checkin_at: r.checkin_at });
    if (data.length < PAGE) break;
  }
  return rows;
}

export async function fetchInteligenciaRaw(
  supabase: Supa,
  clinicId: string,
  now: Date,
  range: PeriodRange,
  windows: LiveWindows,
) {
  const { startISO, endISO, prevStartISO, prevEndISO } = range;
  const { weekStart, weekEnd, monthStart, monthEnd } = windows;

  const capacityQueryStart = new Date(Math.min(weekStart.getTime(), monthStart.getTime()));
  const capacityQueryEnd = new Date(Math.max(weekEnd.getTime(), monthEnd.getTime()));

  // Volume tratado pelos bots numa janela (Horas Economizadas): pré-cadastros
  // validados, conversas de FAQ sem escalar e leads de convênio agendados.
  // kind="patient" são conversas de FAQ; as de convênio (kind="lead") já entram
  // por insurance_intake_leads, sem contar duas vezes.
  const automationCounts = (from: string, to: string) =>
    [
      supabase
        .from("registration_drafts")
        .select("id", { count: "exact", head: true })
        .eq("clinic_id", clinicId)
        .not("processed_at", "is", null)
        .not("validated_at", "is", null)
        .gte("validated_at", from)
        .lt("validated_at", to),
      supabase
        .from("twilio_conversations")
        .select("id", { count: "exact", head: true })
        .eq("clinic_id", clinicId)
        .eq("kind", "patient")
        .is("escalated_at", null)
        .gte("last_message_at", from)
        .lt("last_message_at", to),
      supabase
        .from("insurance_intake_leads")
        .select("id", { count: "exact", head: true })
        .eq("clinic_id", clinicId)
        .not("scheduled_at", "is", null)
        .gte("scheduled_at", from)
        .lt("scheduled_at", to),
    ] as const;

  // shortcut: até 1000 atendimentos por janela (teto do PostgREST, hoje ~200/mês); paginar se houver filtro anual.
  const attendances = (from: string, to: string) =>
    supabase
      .from("metabase_attendance_detail")
      .select("handled_by, humano_resposta_min_uteis")
      .eq("clinic_id", clinicId)
      .gte("opened_at", from)
      .lt("opened_at", to);

  const [
    { data: currentAppointments },
    { data: prevAppointments },
    appointmentHistory,
    { data: therapistsList },
    { data: billingItems },
    { data: patientsList },
    { data: roomsList },
    { data: roomAppointments },
    { data: clinicCapacityAppointments },
    { data: internCheckins },
    { data: specialtiesList },
    { data: liveAppointmentsData },
    { data: insurersList },
    { data: patientInsuranceList },
    { data: allPatientsWithStatus },
    { count: draftsAutomatedCount },
    { count: faqResolvedCount },
    { count: intakeScheduledCount },
    { count: prevDraftsAutomatedCount },
    { count: prevFaqResolvedCount },
    { count: prevIntakeScheduledCount },
    { data: attendanceRows },
    { data: prevAttendanceRows },
  ] = await Promise.all([
    supabase
      .from("appointments")
      .select(
        "id, status, starts_at, ends_at, checkin_at, patient_id, room_id, therapist_id, cancelled_at, patients!inner(clinic_id)"
      )
      .eq("patients.clinic_id", clinicId)
      .gte("starts_at", startISO)
      .lt("starts_at", endISO),

    supabase
      .from("appointments")
      .select("id, status, checkin_at, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .gte("starts_at", prevStartISO)
      .lt("starts_at", prevEndISO),

    // Histórico completo de agendamentos/check-ins: base da regra
    // "paciente = fez check-in" (lib/bi-checkin.ts). Todos os quadros de
    // pacientes (ativos, planos, aniversários, funil) derivam daqui.
    fetchAppointmentHistory(supabase, clinicId),

    supabase
      .from("profiles")
      .select("id, full_name, role, active")
      .eq("clinic_id", clinicId)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true),

    // Billing Items (Cobranças) do período — filtradas pela data da sessão
    // (appointments.starts_at), mesma janela usada nos demais cards. Inclui
    // o convênio via billing_periods.insurer_id (join real, não estimativa).
    supabase
      .from("billing_items")
      .select(
        "id, amount, status, paid_at, appointment_id, appointments!inner(room_id, starts_at, patients!inner(clinic_id)), billing_periods!inner(insurer_id, insurers(id, name))"
      )
      .eq("appointments.patients.clinic_id", clinicId)
      .gte("appointments.starts_at", startISO)
      .lt("appointments.starts_at", endISO),

    supabase
      .from("patients")
      .select("id, full_name, birth_date, status, created_at")
      .eq("clinic_id", clinicId),

    supabase
      .from("rooms")
      .select("id, name, capacity, specialty_id, is_evaluation_room")
      .eq("clinic_id", clinicId),

    // Atendimentos por Sala no período — só sessões com check-in na recepção
    // (antes contava tudo o que estava na agenda, inclusive o que ainda não aconteceu).
    supabase
      .from("appointments")
      .select("id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .not("checkin_at", "is", null)
      .not("status", "in", `(${NON_OCCURRED_STATUSES.join(",")})`)
      .gte("starts_at", startISO)
      .lt("starts_at", endISO),

    // Atendimentos para capacidade/ocupação — também só com check-in
    supabase
      .from("appointments")
      .select("id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .not("checkin_at", "is", null)
      .not("status", "in", `(${NON_OCCURRED_STATUSES.join(",")})`)
      .gte("starts_at", capacityQueryStart.toISOString())
      .lt("starts_at", capacityQueryEnd.toISOString()),

    supabase
      .from("appointments")
      .select(
        "id, patient_id, checkin_at, room_id, appointment_types(requires_intern_ratio), patients!inner(clinic_id)"
      )
      .eq("patients.clinic_id", clinicId)
      .not("checkin_at", "is", null)
      .gte("checkin_at", weekStart.toISOString())
      .lt("checkin_at", weekEnd.toISOString()),

    supabase.from("specialties").select("id, label, intern_count").eq("clinic_id", clinicId).eq("active", true),

    // Atendimentos EM TEMPO REAL: só quem já fez check-in e ainda não saiu
    // (checkout_at nulo). Sessão apenas agendada para este horário não conta.
    supabase
      .from("appointments")
      .select("id, room_id, starts_at, ends_at, status, patient_id, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .not("checkin_at", "is", null)
      .is("checkout_at", null)
      .not("status", "in", `(${NON_OCCURRED_STATUSES.join(",")})`)
      .lte("starts_at", now.toISOString())
      .gte("ends_at", now.toISOString()),

    supabase
      .from("insurers")
      .select("id, name")
      .eq("clinic_id", clinicId),

    // Vínculo de convênios de todos os cadastros da clínica; o filtro para
    // "só quem fez check-in" é feito em memória com o índice de check-ins.
    supabase
      .from("patient_insurance")
      .select("patient_id, insurer_id, is_private, insurers(id, name), patients!inner(clinic_id, status)")
      .eq("patients.clinic_id", clinicId),

    // Todos os pacientes da clínica com status e marcos de estágio
    // (created_at/first_contact_at/evaluated_at/first_session_at/entry_source)
    // — usados no Funil de Onboarding e no card real de "via WhatsApp".
    supabase
      .from("patients")
      .select("id, full_name, status, created_at, entry_source, first_contact_at, evaluated_at, first_session_at")
      .eq("clinic_id", clinicId),

    ...automationCounts(startISO, endISO),
    ...automationCounts(prevStartISO, prevEndISO),
    attendances(startISO, endISO),
    attendances(prevStartISO, prevEndISO),
  ]);

  return {
    currentAppointments,
    prevAppointments,
    appointmentHistory,
    therapistsList,
    billingItems,
    patientsList,
    roomsList,
    roomAppointments,
    clinicCapacityAppointments,
    internCheckins,
    specialtiesList,
    liveAppointmentsData,
    insurersList,
    patientInsuranceList,
    allPatientsWithStatus,
    draftsAutomatedCount,
    faqResolvedCount,
    intakeScheduledCount,
    prevDraftsAutomatedCount,
    prevFaqResolvedCount,
    prevIntakeScheduledCount,
    attendanceRows,
    prevAttendanceRows,
  };
}

export type InteligenciaRaw = Awaited<ReturnType<typeof fetchInteligenciaRaw>>;
export type Rows<K extends keyof InteligenciaRaw> = NonNullable<InteligenciaRaw[K]>;
