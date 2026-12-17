import { createClient } from "@/lib/supabase/server";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { monthStartOf, nextMonthStartOf } from "@/lib/period";
import { civilDateInTimeZone, civilTimeInTimeZone, todayInTimeZone, weekdayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { listOverdueSessionNotes } from "@/lib/session-note-pending";
import { listOverduePlans } from "@/lib/pts-pending";
import { listJourneyPending } from "@/lib/journey-pending";
import { PendenciasPanel } from "./pendencias-panel";
import { CobrarHojePanel } from "./cobrar-hoje-panel";
import { carregarFilaCobranca } from "@/lib/asaas/fila-cobranca";
import { computeIntakeStaleWarning } from "@/lib/insurance-intake-stale";
import { currentWeek, weekBounds, dayIndexInWeek, timeLabel } from "./grade-data";
import { classifyAppointmentKind, GRID_EXCLUDED_STATUSES } from "@/lib/appointment-status-style";
import { GradePanel, type GradeAppointment, type PendingNote, type PendingPlan } from "./grade-panel";
import { PlanosPanel, type PlanRow } from "./planos-panel";
import { SupervisaoShell } from "./supervisao-shell";
import { AcolhimentosPanel, type BatchRow } from "./acolhimentos-panel";
import type { LeadRow, LeadFileRow } from "./acolhimento-lead-drawer";
import { AgendaAvaliacoesPanel } from "./agenda-avaliacoes-panel";
import { getEvaluationPool } from "@/lib/evaluation-agenda";
import { getPendingConfirmationsAction } from "./evaluation-calendar-actions";

export const dynamic = "force-dynamic";

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function SupervisaoPage({ searchParams }: { searchParams: Promise<{ tab?: string; semana?: string }> }) {
  const { tab: initialTab, semana } = await searchParams;
  const supabase = await createClient();

  // ?semana=YYYY-MM-DD (qualquer dia da semana) navega a Agenda Geral; sem ele, a semana atual.
  const week = currentWeek(/^\d{4}-\d{2}-\d{2}$/.test(semana ?? "") ? semana! : todayInTimeZone(CLINIC_TIMEZONE));
  const bounds = weekBounds(week);
  const weekStartIso = zonedDateTimeToUtc(bounds.start, "00:00", CLINIC_TIMEZONE).toISOString();
  const weekEndIso = zonedDateTimeToUtc(bounds.end, "00:00", CLINIC_TIMEZONE).toISOString();
  // Server Component: cada requisição já roda de novo no servidor, não há
  // "re-render" de cliente pra esta chamada ficar instável.
  // eslint-disable-next-line react-hooks/purity
  const intakeBatchesSinceIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: activePatientsCount },
    { count: dueReassessments },
    { data: therapists },
    { data: rooms },
    { data: rawAppointments },
    pendingNotes,
    pendingPlans,
    { data: rawPlans },
    { data: rawIntakeBatches },
    { data: rawIntakeLeads },
    { data: rawInsurers },
    evaluationPool,
    pendingConfirmationsRes,
    journeyPending,
    { data: rawNatVisits },
    { data: rawLocations },
    filaCobranca,
  ] = await Promise.all([
    supabase.from("patients").select("id", { count: "exact", head: true }).eq("status", "ativo"),
    supabase.from("reassessment_alerts").select("id", { count: "exact", head: true }).eq("status", "notificado"),
    supabase
      .from("profiles")
      .select("id, full_name, is_evaluator")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true)
      .order("full_name"),
    supabase
      .from("rooms")
      .select("id, name, capacity, is_evaluation_room")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("name"),
    supabase
      .from("appointments")
      .select(
        "id, starts_at, status, discipline, authorization_id, is_evaluation, is_provisional, is_family_meeting, is_patient_feedback, room_id, therapist_id, rooms(name), therapist:profiles!therapist_id(full_name), patients(full_name)",
      )
      .gte("starts_at", weekStartIso)
      .lt("starts_at", weekEndIso)
      .order("starts_at", { ascending: true }),
    listOverdueSessionNotes(supabase),
    listOverduePlans(supabase),
    supabase
      .from("treatment_plans")
      .select(
        "id, version, status, patient_id, general_objective, family_priorities, patients(full_name), plan_goals(id, description, domain, criterion, status, discipline, horizon, strategy, methodology, supervisor_notes)",
      )
      // Rascunhos (fila de aprovação) + aprovados (PTS vigentes, sempre à mostra).
      .in("status", ["rascunho", "aprovado"])
      .order("version", { ascending: false }),
    // Acolhimentos oriundos de plano de saúde — últimos 30 dias.
    supabase
      .from("insurance_intake_batches")
      .select("id, insurer_id, detected_insurer_name, status, warnings, error, leads_count, created_at, insurers(name)")
      .gte("created_at", intakeBatchesSinceIso)
      .order("created_at", { ascending: false }),
    supabase
      .from("insurance_intake_leads")
      .select(
        "id, batch_id, status, status_reason, rejection_count, patient_full_name, patient_birth_date, patient_cpf, patient_sexo, patient_cid, guardian_full_name, guardian_cpf, guardian_relationship, guardian_email, phone_e164, card_number, plan_name, card_valid_until, guide_number, procedure_code, sessions_authorized, valid_from, valid_to, authorization_password, confidence, warnings, duplicate_patient_id, duplicate_reason, offered_slots, contact_sent_at, last_file_at, slots_sent_at, scheduled_at, extra, insurance_intake_lead_files(id, original_name, mime_type, kind, review_status, extraction, extraction_status)",
      )
      .neq("status", "scheduled")
      .neq("status", "cancelled")
      .order("row_index", { ascending: true }),
    supabase.from("insurers").select("id, name, intake_extraction_profile").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    getEvaluationPool(supabase, DEV_CLINIC_ID),
    getPendingConfirmationsAction(),
    listJourneyPending(supabase),
    // Avaliações em ambiente naturalístico da semana (Parque, Grão-Pará e outros locais cadastrados).
    supabase
      .from("playground_visits")
      .select("id, scheduled_start, playground_series!inner(status, patients(full_name), playground_locations(id, name))")
      .gte("scheduled_start", weekStartIso)
      .lt("scheduled_start", weekEndIso)
      .is("cancelled_at", null)
      .in("playground_series.status", ["rascunho", "liberada", "concluida"])
      .order("scheduled_start", { ascending: true }),
    supabase.from("playground_locations").select("id, name").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("name"),
    // Falha na fila de cobrança nunca derruba a supervisão.
    carregarFilaCobranca(supabase, todayInTimeZone(CLINIC_TIMEZONE)).catch(() => []),
  ]);

  const nAgenda1a = evaluationPool.length;

  const weekAppointments = (rawAppointments ?? []).filter((a) => !GRID_EXCLUDED_STATUSES.includes(a.status));

  const gradeAppointments: GradeAppointment[] = weekAppointments
    .map((a) => {
      const dayIndex = dayIndexInWeek(a.starts_at, week, CLINIC_TIMEZONE);
      if (dayIndex < 0) return null; // sessão de fim de semana — a grade só mostra Seg-Sex
      const therapist = Array.isArray(a.therapist) ? a.therapist[0] : a.therapist;
      const patient = Array.isArray(a.patients) ? a.patients[0] : a.patients;
      const room = Array.isArray(a.rooms) ? a.rooms[0] : a.rooms;
      return {
        id: a.id,
        dayIndex,
        timeLabel: timeLabel(a.starts_at, CLINIC_TIMEZONE),
        patientName: patient?.full_name ?? "—",
        therapistId: a.therapist_id,
        therapistName: therapist?.full_name ?? "—",
        roomId: a.room_id,
        roomName: room?.name ?? "—",
        place: room?.name ?? "—",
        status: a.status,
        kind: classifyAppointmentKind({
          isEvaluation: a.is_evaluation,
          // Avaliação realizada segue provisória no banco (guard de guia), mas não aguarda aprovação.
          isProvisional: a.is_provisional && a.status !== "realizada",
          discipline: a.discipline,
          isFamilyMeeting: a.is_family_meeting,
          isPatientFeedback: a.is_patient_feedback,
        }),
      };
    })
    .filter((a): a is GradeAppointment => a !== null);

  for (const v of rawNatVisits ?? []) {
    const dayIndex = dayIndexInWeek(v.scheduled_start, week, CLINIC_TIMEZONE);
    if (dayIndex < 0) continue;
    const series = Array.isArray(v.playground_series) ? v.playground_series[0] : v.playground_series;
    const patient = Array.isArray(series?.patients) ? series.patients[0] : series?.patients;
    const location = Array.isArray(series?.playground_locations) ? series.playground_locations[0] : series?.playground_locations;
    gradeAppointments.push({
      id: v.id,
      dayIndex,
      timeLabel: timeLabel(v.scheduled_start, CLINIC_TIMEZONE),
      patientName: patient?.full_name ?? "—",
      therapistId: "",
      therapistName: "Ambiente naturalístico",
      roomId: location?.id ?? "",
      roomName: location?.name ?? "—",
      place: location?.name ?? "—",
      status: "confirmada",
      kind: "avaliacao",
      naturalistic: true,
    });
  }

  const pendingNoteRows: PendingNote[] = pendingNotes.map((p) => ({
    appointmentId: p.appointmentId,
    therapistName: p.therapistName,
    patientName: p.patientName,
    hoursOverdue: p.hoursOverdue,
  }));

  const pendingPlanRows: PendingPlan[] = pendingPlans.map((p) => ({
    patientId: p.patientId,
    patientName: p.patientName,
    daysOverdue: p.daysOverdue,
  }));

  // "Evolução em 24h": das sessões `realizada` desta semana, quantas já têm
  // session_notes registrada em até 24h depois do horário da sessão.
  const realizedThisWeek = weekAppointments.filter((a) => a.status === "realizada");
  let onTimePercent: number | null = null;
  if (realizedThisWeek.length > 0) {
    const { data: notes } = await supabase
      .from("session_notes")
      .select("appointment_id, created_at_server")
      .in(
        "appointment_id",
        realizedThisWeek.map((a) => a.id),
      );
    const earliestNoteByAppointment = new Map<string, string>();
    for (const note of notes ?? []) {
      const current = earliestNoteByAppointment.get(note.appointment_id);
      if (!current || note.created_at_server < current) {
        earliestNoteByAppointment.set(note.appointment_id, note.created_at_server);
      }
    }
    const onTime = realizedThisWeek.filter((a) => {
      const noteAt = earliestNoteByAppointment.get(a.id);
      if (!noteAt) return false;
      return new Date(noteAt).getTime() - new Date(a.starts_at).getTime() <= 24 * 60 * 60 * 1000;
    }).length;
    onTimePercent = Math.round((onTime / realizedThisWeek.length) * 100);
  }

  const carteira = {
    sessionsInGrid: weekAppointments.length,
    provisionalNoGuide: weekAppointments.filter((a) => a.is_provisional && !a.authorization_id).length,
    onTimePercent,
  };

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const monthStart = monthStartOf(today);
  const monthEnd = nextMonthStartOf(today);
  const planPatientIds = Array.from(new Set((rawPlans ?? []).map((p) => p.patient_id)));
  const { data: rawMonthAppointments } = planPatientIds.length
    ? await supabase
        .from("appointments")
        .select("id, patient_id, starts_at, ends_at, discipline, rooms(name)")
        .in("patient_id", planPatientIds)
        .gte("starts_at", zonedDateTimeToUtc(monthStart, "00:00", CLINIC_TIMEZONE).toISOString())
        .lt("starts_at", zonedDateTimeToUtc(monthEnd, "00:00", CLINIC_TIMEZONE).toISOString())
        .not("status", "in", NON_OCCURRED_IN_FILTER)
        .order("starts_at", { ascending: true })
    : { data: [] };
  const monthLabel = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const WEEKDAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

  const plans: PlanRow[] = (rawPlans ?? [])
    .map((plan): PlanRow => {
    const patient = Array.isArray(plan.patients) ? plan.patients[0] : plan.patients;
    const goals = plan.plan_goals ?? [];
    return {
      id: plan.id,
      status: plan.status === "aprovado" ? "aprovado" : "rascunho",
      patientName: patient?.full_name ?? "—",
      monthLabel,
      monthSessions: (rawMonthAppointments ?? [])
        .filter((a) => a.patient_id === plan.patient_id)
        .map((a) => {
          const room = Array.isArray(a.rooms) ? a.rooms[0] : a.rooms;
          return {
            id: a.id,
            date: civilDateInTimeZone(new Date(a.starts_at), CLINIC_TIMEZONE),
            weekday: WEEKDAYS[weekdayInTimeZone(a.starts_at, CLINIC_TIMEZONE)] ?? "",
            time: `${civilTimeInTimeZone(a.starts_at, CLINIC_TIMEZONE)} – ${civilTimeInTimeZone(a.ends_at, CLINIC_TIMEZONE)}`,
            discipline: a.discipline,
            roomName: room?.name ?? null,
          };
        }),
      version: plan.version,
      generalObjective: plan.general_objective,
      familyPriorities: plan.family_priorities,
      disciplines: Array.from(new Set(goals.map((g) => g.discipline))),
      goals: goals.map((g) => ({
        id: g.id,
        discipline: g.discipline,
        description: g.description,
        domain: g.domain,
        criterion: g.criterion,
        status: g.status,
        horizon: g.horizon,
        strategy: g.strategy,
        methodology: g.methodology,
        supervisorNotes: g.supervisor_notes,
      })),
    };
    })
    .sort(
      (a, b) =>
        Number(b.status === "rascunho") - Number(a.status === "rascunho") ||
        a.patientName.localeCompare(b.patientName, "pt-BR"),
    );
  const plansToApproveCount = plans.filter((p) => p.status === "rascunho").length;

  const intakeBatches: BatchRow[] = (rawIntakeBatches ?? []).map((b) => {
    const insurer = Array.isArray(b.insurers) ? b.insurers[0] : b.insurers;
    return {
      id: b.id,
      insurerName: insurer?.name ?? null,
      detectedInsurerName: b.detected_insurer_name,
      status: b.status,
      warnings: b.warnings ?? [],
      error: b.error,
      createdAtLabel: fmtDateTime(b.created_at),
      leadsCount: b.leads_count,
    };
  });

  const intakeLeadsByBatch: Record<string, LeadRow[]> = {};
  for (const l of rawIntakeLeads ?? []) {
    const files: LeadFileRow[] = (l.insurance_intake_lead_files ?? []).map((f) => ({
      id: f.id,
      original_name: f.original_name,
      mime_type: f.mime_type,
      kind: f.kind as LeadFileRow["kind"],
      review_status: f.review_status as LeadFileRow["review_status"],
      extraction: f.extraction as LeadFileRow["extraction"],
      extraction_status: f.extraction_status as LeadFileRow["extraction_status"],
    }));
    const row: LeadRow = {
      id: l.id,
      batch_id: l.batch_id,
      status: l.status,
      status_reason: l.status_reason,
      rejection_count: l.rejection_count,
      patient_full_name: l.patient_full_name,
      patient_birth_date: l.patient_birth_date,
      patient_cpf: l.patient_cpf,
      patient_sexo: l.patient_sexo,
      patient_cid: l.patient_cid,
      guardian_full_name: l.guardian_full_name,
      guardian_cpf: l.guardian_cpf,
      guardian_relationship: l.guardian_relationship,
      guardian_email: l.guardian_email,
      phone_e164: l.phone_e164,
      card_number: l.card_number,
      plan_name: l.plan_name,
      card_valid_until: l.card_valid_until,
      guide_number: l.guide_number,
      procedure_code: l.procedure_code,
      sessions_authorized: l.sessions_authorized,
      valid_from: l.valid_from,
      valid_to: l.valid_to,
      authorization_password: l.authorization_password,
      confidence: (l.confidence as Record<string, number>) ?? {},
      warnings: l.warnings ?? [],
      duplicate_patient_id: l.duplicate_patient_id,
      duplicate_reason: l.duplicate_reason,
      offered_slots: l.offered_slots as LeadRow["offered_slots"],
      staleWarning: computeIntakeStaleWarning(l.status, {
        contact_sent_at: l.contact_sent_at,
        last_file_at: l.last_file_at,
        slots_sent_at: l.slots_sent_at,
        scheduled_at: l.scheduled_at,
      }),
      extra: (l.extra as LeadRow["extra"]) ?? null,
      files,
    };
    (intakeLeadsByBatch[l.batch_id] ??= []).push(row);
  }

  const nAcolhimentos = (rawIntakeLeads ?? []).filter((l) => l.status === "extracted" || l.status === "pending_supervisor").length;
  // Piscar o badge só pro subconjunto que já tem laudo/guia esperando
  // validação humana AGORA (não o "extracted" genérico, que é só cadastro
  // pra revisar campo a campo).
  const nPendingValidation = (rawIntakeLeads ?? []).filter((l) => l.status === "pending_supervisor").length;
  const intakeInsurers = (rawInsurers ?? []).map((i) => ({ id: i.id, name: i.name, intake_extraction_profile: i.intake_extraction_profile }));

  return (
    <>
    <SupervisaoShell
      initialTab={initialTab}
      nPlanos={plansToApproveCount}
      nAcolhimentos={nAcolhimentos}
      nAcolhimentosUrgent={nPendingValidation > 0}
      nAgenda1a={nAgenda1a}
      nPendencias={journeyPending.length + filaCobranca.length}
      pendenciasTab={
        <>
          <CobrarHojePanel itens={filaCobranca} />
          <PendenciasPanel items={journeyPending} />
        </>
      }
      agenda1aTab={
        <AgendaAvaliacoesPanel
          pool={evaluationPool}
          pendingConfirmations={pendingConfirmationsRes.success ? pendingConfirmationsRes.pending : []}
          therapists={(therapists ?? []).filter((t) => t.is_evaluator).map((t) => ({ id: t.id, name: t.full_name }))}
          rooms={(rooms ?? []).map((r) => ({ id: r.id, name: r.name, isEvaluationRoom: r.is_evaluation_room }))}
          acolhimentosPanel={
            <AcolhimentosPanel
              batches={intakeBatches}
              leadsByBatch={intakeLeadsByBatch}
              insurers={intakeInsurers}
              therapists={(therapists ?? []).map((t) => ({ id: t.id, name: t.full_name }))}
              rooms={(rooms ?? []).map((r) => ({ id: r.id, name: r.name }))}
            />
          }
          acolhimentosCount={nAcolhimentos}
          acolhimentosUrgent={nPendingValidation > 0}
        />
      }
      gradeTab={
        <GradePanel
          weekLabel={week.rangeLabel}
          weekStart={week.days[0]}
          isCurrentWeek={week.days[0] === currentWeek(today).days[0]}
          weekNumber={week.weekNumber}
          activePatientsCount={activePatientsCount ?? 0}
          dueReassessments={dueReassessments ?? 0}
          therapists={(therapists ?? []).map((t) => ({ id: t.id, name: t.full_name }))}
          rooms={(rooms ?? []).map((r) => ({ id: r.id, name: r.name, capacity: r.capacity }))}
          locations={(rawLocations ?? []).map((l) => ({ id: l.id, name: l.name }))}
          appointments={gradeAppointments}
          pendingNotes={pendingNoteRows}
          pendingPlans={pendingPlanRows}
          carteira={carteira}
        />
      }
      planosTab={<PlanosPanel plans={plans} />}
    />
    </>
  );
}
