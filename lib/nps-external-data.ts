// lib/nps-external-data.ts
// Loader server-side compartilhado de NPS Externo + avaliações do portal ("Avalie").
// Reutilizado por `/gestor/nps` e pelo espelhamento no Mural da Família
// (`/gestor/mural` e `/supervisao/mural`), executando todas as consultas em paralelo.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { currentMonthRange } from "@/app/gestor/data";
import type { NpsPrevious, ScoreDistribution } from "@/app/gestor/nps/nps-metrics-cards";
import type { FamilyFeedbackRow } from "@/app/gestor/nps/family-feedback-panel";
import {
  buildNpsMessages,
  type NpsMessageItem,
  type RawFamilyFeedbackMessage,
  type RawNpsSurveyMessage,
} from "@/app/gestor/nps/nps-messages-pure";
import { normalizeFeedbackToNps10, normalizeTwilioScoreToNps10 } from "@/lib/family-feedback";

export type ExternalNpsData = {
  avgScore: number | null;
  responseCount: number;
  distribution: ScoreDistribution[];
  combinedScore10: number | null;
  combinedResponseCount: number;
  monthlyAvgScore: number | null;
  monthlyResponseCount: number;
  satisfiedPct: number | null;
  previous: NpsPrevious;
  pendingAlertsCount: number;
  familyFeedback: FamilyFeedbackRow[];
  npsMessages: NpsMessageItem[];
};

const avg1 = (nums: number[]): number | null =>
  nums.length > 0 ? Math.round((nums.reduce((sum, n) => sum + n, 0) / nums.length) * 10) / 10 : null;

/** % de notas 4 e 5 (satisfeitos) entre as respostas CSAT 1 a 5; null sem respostas. */
const satisfiedPct = (scores: number[]): number | null =>
  scores.length > 0 ? Math.round((scores.filter((s) => s >= 4).length / scores.length) * 100) : null;

export async function loadExternalNpsData(supabase: SupabaseClient<Database>): Promise<ExternalNpsData> {
  const { startISO, endISO } = currentMonthRange();
  const prevStartISO = new Date(
    Date.UTC(new Date(startISO).getUTCFullYear(), new Date(startISO).getUTCMonth() - 1, 1),
  ).toISOString();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;

  const [
    { data: monthSurveys },
    { data: monthlySurveys },
    { count: pendingAlertsCount },
    { data: monthFamilyFeedback },
    { data: familyFeedbackRaw },
    { data: surveyMessagesRaw },
    { data: prevSurveys },
    { data: prevMonthlySurveys },
    { data: prevFamilyFeedback },
  ] = await Promise.all([
    db
      .from("nps_surveys")
      .select("score, responded_at")
      .in("trigger_type", ["evaluation", "devolutiva"])
      .gte("dispatched_at", startISO)
      .lt("dispatched_at", endISO)
      .not("responded_at", "is", null),
    db
      .from("nps_surveys")
      .select("score, responded_at")
      .eq("trigger_type", "mensal")
      .gte("dispatched_at", startISO)
      .lt("dispatched_at", endISO)
      .not("responded_at", "is", null),
    supabase
      .from("nps_surveys")
      .select("id", { count: "exact", head: true })
      .in("alert_status", ["pending_contact", "em_atendimento"]),
    supabase
      .from("family_feedback")
      .select("category_ratings, created_at")
      .gte("created_at", startISO)
      .lt("created_at", endISO),
    supabase
      .from("family_feedback")
      .select("id, category_ratings, comments, created_at, patients(full_name), guardians(full_name)")
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("nps_surveys")
      .select("id, score, trigger_type, feedback_text, responded_at, alert_status, patients(full_name), guardians(full_name)")
      .not("responded_at", "is", null)
      .not("feedback_text", "is", null)
      .neq("feedback_text", "")
      .order("responded_at", { ascending: false })
      .limit(100),
    // Mês anterior: base do comparativo (regra 1), só as colunas usadas nas médias.
    db
      .from("nps_surveys")
      .select("score")
      .in("trigger_type", ["evaluation", "devolutiva"])
      .gte("dispatched_at", prevStartISO)
      .lt("dispatched_at", startISO)
      .not("responded_at", "is", null),
    db
      .from("nps_surveys")
      .select("score")
      .eq("trigger_type", "mensal")
      .gte("dispatched_at", prevStartISO)
      .lt("dispatched_at", startISO)
      .not("responded_at", "is", null),
    supabase.from("family_feedback").select("category_ratings").gte("created_at", prevStartISO).lt("created_at", startISO),
  ]);

  const scores = ((monthSurveys as { score: number | null }[] | null) ?? [])
    .map((s) => s.score)
    .filter((s): s is number => s != null);
  const avgScore = avg1(scores);

  const distribution: ScoreDistribution[] = [1, 2, 3, 4, 5].map((score) => ({
    score,
    count: scores.filter((s) => s === score).length,
  }));

  const monthlyScores = ((monthlySurveys as { score: number | null }[] | null) ?? [])
    .map((s) => s.score)
    .filter((s): s is number => s != null);
  const monthlyAvgScore = avg1(monthlyScores);

  const normalizedFamily = (monthFamilyFeedback ?? [])
    .map((f) => normalizeFeedbackToNps10(f.category_ratings as Record<string, string>))
    .filter((n): n is number => n != null);
  const normalizedTwilio = scores.map(normalizeTwilioScoreToNps10);
  const combinedAll = [...normalizedTwilio, ...monthlyScores, ...normalizedFamily];
  const combinedScore10 = avg1(combinedAll);

  const prevScores = ((prevSurveys as { score: number | null }[] | null) ?? [])
    .map((s) => s.score)
    .filter((s): s is number => s != null);
  const prevMonthlyScores = ((prevMonthlySurveys as { score: number | null }[] | null) ?? [])
    .map((s) => s.score)
    .filter((s): s is number => s != null);
  const prevFamilyNormalized = (prevFamilyFeedback ?? [])
    .map((f) => normalizeFeedbackToNps10(f.category_ratings as Record<string, string>))
    .filter((n): n is number => n != null);

  const previous: NpsPrevious = {
    avgScore: avg1(prevScores),
    responseCount: prevScores.length,
    monthlyAvgScore: avg1(prevMonthlyScores),
    combinedScore10: avg1([...prevScores.map(normalizeTwilioScoreToNps10), ...prevMonthlyScores, ...prevFamilyNormalized]),
    satisfiedPct: satisfiedPct(prevScores),
  };

  const familyFeedback: FamilyFeedbackRow[] = (familyFeedbackRaw ?? []).slice(0, 20).map((f) => {
    const patient = Array.isArray(f.patients) ? f.patients[0] : f.patients;
    const guardian = Array.isArray(f.guardians) ? f.guardians[0] : f.guardians;
    return {
      id: f.id,
      patientName: patient?.full_name ?? "Paciente",
      guardianName: guardian?.full_name ?? null,
      categoryRatings: (f.category_ratings ?? {}) as Record<string, string>,
      comments: f.comments,
      dateLabel: new Date(f.created_at).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE }),
    };
  });

  const npsMessages = buildNpsMessages(
    (surveyMessagesRaw as RawNpsSurveyMessage[] | null) ?? [],
    (familyFeedbackRaw as RawFamilyFeedbackMessage[] | null) ?? [],
  );

  return {
    avgScore,
    responseCount: scores.length,
    distribution,
    combinedScore10,
    combinedResponseCount: combinedAll.length,
    monthlyAvgScore,
    monthlyResponseCount: monthlyScores.length,
    satisfiedPct: satisfiedPct(scores),
    previous,
    pendingAlertsCount: pendingAlertsCount ?? 0,
    familyFeedback,
    npsMessages,
  };
}
