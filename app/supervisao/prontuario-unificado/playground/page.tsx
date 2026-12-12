import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { ProntuarioSubnav } from "@/components/prontuario/prontuario-subnav";
import { PlaygroundAssessmentIndexList } from "@/components/playground/assessment-index-list";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { getPlaygroundAssessmentIndex } from "@/lib/playground/assessment-index";
import { filterAssessmentIndex } from "@/lib/playground/assessment-index-pure";

export const dynamic = "force-dynamic";

/** Prontuário da Supervisão: avaliações do playground de todas as crianças. */
export default async function SupervisaoProntuarioPlaygroundPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await canViewPlaygroundAssessments(supabase, user.id))) redirect("/supervisao/prontuario-unificado");

  const { q } = await searchParams;
  const all = await getPlaygroundAssessmentIndex(createAdminClient());
  const rows = filterAssessmentIndex(all, q);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <ProntuarioSubnav base="/supervisao/prontuario-unificado" activeTab="playground" showPlayground />
      <PageContainer>
        <PageHeader hideTitle title="Avaliação em ambiente naturalístico" />
        <PlaygroundAssessmentIndexList rows={rows} query={q ?? ""} totalCount={all.length} hrefPrefix="/supervisao/playground" canEmit />
      </PageContainer>
    </main>
  );
}
