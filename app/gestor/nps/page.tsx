import { createClient } from "@/lib/supabase/server";
import { loadExternalNpsData } from "@/lib/nps-external-data";
import { NpsTabbedView } from "./nps-tabbed-view";
import { NpsRetroativoButton } from "./nps-retroativo-button";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";

export const dynamic = "force-dynamic";

export default async function NpsPage() {
  const supabase = await createClient();
  const data = await loadExternalNpsData(supabase);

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
          avgScore={data.avgScore}
          responseCount={data.responseCount}
          distribution={data.distribution}
          combinedScore10={data.combinedScore10}
          combinedResponseCount={data.combinedResponseCount}
          monthlyAvgScore={data.monthlyAvgScore}
          monthlyResponseCount={data.monthlyResponseCount}
          satisfiedPct={data.satisfiedPct}
          previous={data.previous}
          pendingAlertsCount={data.pendingAlertsCount}
          familyFeedback={data.familyFeedback}
          npsMessages={data.npsMessages}
        />
      </PageContainer>
    </main>
  );
}
