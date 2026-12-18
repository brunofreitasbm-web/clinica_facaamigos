import type { Supa } from "@/lib/supa";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getPatientJourneys } from "@/lib/patient-journey";
import { CANCELLED_APPOINTMENT_STATUSES } from "@/lib/patient-journey-pure";
import { listOverdueSessionNotes } from "@/lib/session-note-pending";
import { buildJourneyPending, describePending, stageOfJourney, type PendingCandidate, type PendingItem } from "@/lib/journey-pending-pure";

/** Só cobra relatório de anamnese de avaliações recentes: paciente antigo sem registro não é pendência real. */
const ANAMNESE_LOOKBACK_DAYS = 90;
const FINAL_STATUSES = ["alta", "evadido", "arquivado"];

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const earliest = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => Boolean(d)).sort()[0] ?? null;

/**
 * Onde cada paciente está parado na jornada (autorização → avaliação → anamnese →
 * ambiente naturalístico → PTS → devolutiva → sessões → evolução) e quem deve agir.
 * Consultas independentes em paralelo; o status vem de getPatientJourneys.
 */
export async function listJourneyPending(supabase: Supa): Promise<PendingItem[]> {
  const [{ data: patients }, overdueNotes] = await Promise.all([
    supabase
      .from("patients")
      .select("id, full_name, status, created_at, evaluated_at, first_session_at")
      .eq("clinic_id", DEV_CLINIC_ID)
      .not("status", "in", `(${FINAL_STATUSES.join(",")})`),
    listOverdueSessionNotes(supabase),
  ]);
  const all = patients ?? [];
  const inJourney = all.filter((p) => p.status !== "ativo" && !p.first_session_at);
  const ids = all.map((p) => p.id);

  const empty = { data: [] as never[] };
  const [journeys, evalsRes, draftsRes, plansRes, anamnesesRes, devolutivasRes, seriesRes] = await Promise.all([
    getPatientJourneys(supabase, inJourney),
    ids.length
      ? supabase
          .from("appointments")
          .select("patient_id, starts_at, status, therapist:profiles!therapist_id(full_name)")
          .in("patient_id", ids)
          .eq("is_evaluation", true)
      : empty,
    inJourney.length
      ? supabase
          .from("registration_drafts")
          .select("patient_id, created_at, guide_sent_at, plan_authorized_at, scheduling_enabled_at")
          .in("patient_id", inJourney.map((p) => p.id))
          .neq("status", "rejected")
      : empty,
    inJourney.length
      ? supabase
          .from("treatment_plans")
          .select("patient_id, status, approved_at")
          .in("patient_id", inJourney.map((p) => p.id))
      : empty,
    ids.length ? supabase.from("anamneses").select("patient_id, conducted_at").in("patient_id", ids) : empty,
    ids.length ? supabase.from("meetings").select("patient_id").eq("kind", "devolutiva").in("patient_id", ids) : empty,
    supabase
      .from("playground_series")
      .select("id, patient_id, status, created_at, released_at, patients(full_name)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .in("status", ["rascunho", "liberada"]),
  ]);

  const evals = evalsRes.data ?? [];
  const drafts = draftsRes.data ?? [];
  const plans = plansRes.data ?? [];
  const anamnesePatients = new Map<string, string>();
  for (const a of anamnesesRes.data ?? []) {
    const cur = anamnesePatients.get(a.patient_id);
    if (!cur || a.conducted_at < cur) anamnesePatients.set(a.patient_id, a.conducted_at);
  }
  const withDevolutiva = new Set((devolutivasRes.data ?? []).map((m) => m.patient_id));

  const out: PendingCandidate[] = [];
  const now = Date.now();
  const lookbackCutoff = new Date(Date.now() - ANAMNESE_LOOKBACK_DAYS * 86_400_000).toISOString();

  for (const p of all) {
    const myEvals = evals.filter((e) => e.patient_id === p.id);
    const live = myEvals.filter((e) => !(CANCELLED_APPOINTMENT_STATUSES as readonly string[]).includes(e.status));
    const realized = live.filter((e) => e.status === "realizada").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const evaluatedAt = p.evaluated_at ?? realized[0]?.starts_at ?? null;
    const evaluator = one(realized[0]?.therapist ?? null)?.full_name ?? null;
    const base = { patientId: p.id, patientName: p.full_name };

    const journey = journeys.get(p.id)?.journey;
    const stage = journey ? stageOfJourney(journey.key) : null;
    if (journey && stage) {
      const myDrafts = drafts.filter((d) => d.patient_id === p.id);
      const approved = plans.find((t) => t.patient_id === p.id && t.status === "aprovado");
      const since =
        (stage === "autorizacao" && (earliest(myDrafts.map((d) => d.guide_sent_at)) ?? earliest(myDrafts.map((d) => d.created_at)))) ||
        (stage === "agendar_avaliacao" && earliest(myDrafts.flatMap((d) => [d.plan_authorized_at, d.scheduling_enabled_at]))) ||
        (stage === "avaliacao_pendente" && earliest(live.map((e) => e.starts_at))) ||
        (stage === "registrar_guia" || stage === "criar_pts" || stage === "revisar_pts" ? evaluatedAt : null) ||
        (stage === "marcar_sessao" && approved?.approved_at) ||
        p.created_at;
      const person = stage === "criar_pts" || stage === "avaliacao_pendente" ? evaluator : null;
      out.push({
        ...base,
        id: `${stage}-${p.id}`,
        stage,
        since,
        detail: describePending(stage, {
          since,
          now,
          insurer: journeys.get(p.id)?.insurerName,
          person,
          guideSentAt: earliest(myDrafts.map((d) => d.guide_sent_at)),
          extra: journey.detail,
        }),
        ownerName: person,
      });
    }

    const anamneseAt = anamnesePatients.get(p.id);
    if (evaluatedAt && !anamneseAt && evaluatedAt >= lookbackCutoff) {
      out.push({ ...base, id: `relatorio_anamnese-${p.id}`, stage: "relatorio_anamnese", since: evaluatedAt, ownerName: evaluator, detail: describePending("relatorio_anamnese", { since: evaluatedAt, now, person: evaluator }) });
    }
    if (anamneseAt && !withDevolutiva.has(p.id)) {
      out.push({ ...base, id: `reuniao_devolutiva-${p.id}`, stage: "reuniao_devolutiva", since: anamneseAt, detail: describePending("reuniao_devolutiva", { since: anamneseAt, now }) });
    }
  }

  for (const s of seriesRes.data ?? []) {
    out.push({
      id: `ambiente_naturalistico-${s.id}`,
      patientId: s.patient_id,
      patientName: one(s.patients)?.full_name ?? "—",
      stage: "ambiente_naturalistico",
      since: s.released_at ?? s.created_at,
      detail: describePending("ambiente_naturalistico", {
        since: s.released_at ?? s.created_at,
        now,
        extra: s.status === "rascunho" ? "Série criada, ainda não liberada" : "Série liberada, visitas não concluídas",
      }),
    });
  }

  for (const n of overdueNotes) {
    out.push({
      id: `evolucao-${n.appointmentId}`,
      patientId: null,
      patientName: n.patientName,
      stage: "evolucao",
      since: n.startsAt,
      ownerName: n.therapistName,
      detail: describePending("evolucao", { since: n.startsAt, now, person: n.therapistName }),
    });
  }

  return buildJourneyPending(out, now);
}
