import { getSessionProfile } from "@/lib/session-profile";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getReportDue } from "@/lib/playground/report-due";
import { canSeeReportDueNotice } from "@/lib/playground/report-due-pure";
import { ReportDueNotice } from "@/components/report-due-notice";

/**
 * Aviso de relatório de avaliação a emitir para devolutivas já agendadas.
 * Só avaliador e supervisão (sem gestor). Usar dentro de <Suspense>.
 */
export async function ReportDueGate() {
  const { user, profile } = await getSessionProfile();
  if (!user || !profile) return null;
  let isEvaluator = false;
  if (profile.role === "terapeuta") {
    const supabase = await createClient();
    const { data } = await supabase.from("profiles").select("is_evaluator").eq("id", user.id).maybeSingle();
    isEvaluator = data?.is_evaluator === true;
  }
  if (!canSeeReportDueNotice(profile.role, isEvaluator)) return null;
  const due = await getReportDue(createAdminClient());
  return <ReportDueNotice items={due} />;
}
