import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { currentMonthRange } from "../data";
import { type NpsPrevious, type ScoreDistribution } from "./nps-metrics-cards";
import { type FamilyFeedbackRow } from "./family-feedback-panel";
import { buildNpsMessages, type RawFamilyFeedbackMessage, type RawNpsSurveyMessage } from "./nps-messages-pure";
import { normalizeFeedbackToNps10, normalizeTwilioScoreToNps10 } from "@/lib/family-feedback";
import { NpsTabbedView } from "./nps-tabbed-view";
import { NpsRetroativoButton } from "./nps-retroativo-button";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";

export const dynamic = "force-dynamic";

const avg1 = (nums: number[]): number | null =>
  nums.length > 0 ? Math.round((nums.reduce((sum, n) => sum + n, 0) / nums.length) * 10) / 10 : null;

/** % de notas 4 e 5 (satisfeitos) entre as respostas CSAT 1 a 5; null sem respostas. */
const satisfiedPct = (scores: number[]): number | null =>
  scores.length > 0 ? Math.round((scores.filter((s) => s >= 4).length / scores.length) * 100) : null;

export default async function NpsPage() {
  const supabase = await createClient();
  const { startISO, endISO } = currentMonthRange();
  const prevStartISO = new Date(Date.UTC(new Date(startISO).getUTCFullYear(), new Date(startISO).getUTCMonth() - 1, 1)).toISOString();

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
    (supabase as any)
      .from("nps_surveys")
      .select("score, responded_at")
      .in("trigger_type", ["evaluation", "devolutiva"])
      .gte("dispatched_at", startISO)
      .lt("dispatched_at", endISO)
      .not("responded_at", "is", null),
    (supabase as any)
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
    (supabase as any)
      .from("nps_surveys")
      .select("id, score, trigger_type, feedback_text, responded_at, alert_status, patients(full_name), guardians(full_name)")
      .not("responded_at", "is", null)
      .not("feedback_text", "is", null)
      .neq("feedback_text", "")
      .order("responded_at", { ascending: false })
      .limit(100),
    // Mês anterior: base do comparativo (regra 1), só as colunas usadas nas médias.
    (supabase as any)
      .from("nps_surveys")
      .select("score")
      .in("trigger_type", ["evaluation", "devolutiva"])
      .gte("dispatched_at", prevStartISO)
      .lt("dispatched_at", startISO)
      .not("responded_at", "is", null),
    (supabase as any)
      .from("nps_surveys")
      .select("score")
      .eq("trigger_type", "mensal")
      .gte("dispatched_at", prevStartISO)
      .lt("dispatched_at", startISO)
      .not("responded_at", "is", null),
    supabase.from("family_feedback").select("category_ratings").gte("created_at", prevStartISO).lt("created_at", startISO),
  ]);

  const scores = ((monthSurveys as any[]) ?? []).map((s: any) => s.score).filter((s: any): s is number => s != null);
  const avgScore = scores.length > 0 ? Math.round((scores.reduce((sum: number, s: number) => sum + s, 0) / scores.length) * 10) / 10 : null;

  const distribution: ScoreDistribution[] = [1, 2, 3, 4, 5].map((score) => ({
    score,
    count: scores.filter((s: number) => s === score).length,
  }));

  const monthlyScores = ((monthlySurveys as any[]) ?? []).map((s: any) => s.score).filter((s: any): s is number => s != null);
  const monthlyAvgScore =
    monthlyScores.length > 0
      ? Math.round((monthlyScores.reduce((sum: number, s: number) => sum + s, 0) / monthlyScores.length) * 10) / 10
      : null;

  const normalizedFamily = (monthFamilyFeedback ?? [])
    .map((f) => normalizeFeedbackToNps10(f.category_ratings as Record<string, string>))
    .filter((n): n is number => n != null);
  const normalizedTwilio = scores.map(normalizeTwilioScoreToNps10);
  const combinedAll = [...normalizedTwilio, ...monthlyScores, ...normalizedFamily];
  const combinedScore10 = avg1(combinedAll);

  const prevScores = ((prevSurveys as any[]) ?? []).map((s: any) => s.score).filter((s: any): s is number => s != null);
  const prevMonthlyScores = ((prevMonthlySurveys as any[]) ?? []).map((s: any) => s.score).filter((s: any): s is number => s != null);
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

  return (
    <main className="flex flex-1 flex-col">

      <PageHeader
        hideTitle
        actions={<NpsRetroativoButton />}
        title="NPS · Pesquisas de Satisfação"
        description="Gestão centralizada de pesquisas de satisfação: acompanhe o NPS Externo (Pacientes & Famílias) e o NPS Interno (Equipe Multidisciplinar)."
      />
      <PageContainer>

        <NpsTabbedView
          avgScore={avgScore}
          responseCount={scores.length}
          distribution={distribution}
          combinedScore10={combinedScore10}
          combinedResponseCount={combinedAll.length}
          monthlyAvgScore={monthlyAvgScore}
          monthlyResponseCount={monthlyScores.length}
          satisfiedPct={satisfiedPct(scores)}
          previous={previous}
          pendingAlertsCount={pendingAlertsCount ?? 0}
          familyFeedback={familyFeedback}
          npsMessages={npsMessages}
        />
      </PageContainer>
    </main>
  );
}
