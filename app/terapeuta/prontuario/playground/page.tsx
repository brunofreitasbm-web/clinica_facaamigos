import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/page-header";
import { ProntuarioSubnav } from "@/components/prontuario/prontuario-subnav";
import { PlaygroundAssessmentIndexList } from "@/components/playground/assessment-index-list";
import { canViewPlaygroundAssessments } from "@/lib/playground/assessment-access";
import { getPlaygroundAssessmentIndex } from "@/lib/playground/assessment-index";
import { filterAssessmentIndex } from "@/lib/playground/assessment-index-pure";

export const dynamic = "force-dynamic";

/** Prontuário do terapeuta avaliador: avaliações do playground de todas as crianças. */
export default async function TerapeutaProntuarioPlaygroundPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await canViewPlaygroundAssessments(supabase, user.id))) redirect("/terapeuta/prontuario");

  const { q } = await searchParams;
  const all = await getPlaygroundAssessmentIndex(createAdminClient());
  const rows = filterAssessmentIndex(all, q);

  return (
    <main className="flex flex-1 flex-col pb-24 md:pb-0">
      <PageHeader axisLabel="Terapeuta" title="Prontuário & Auditoria" />
      <ProntuarioSubnav base="/terapeuta/prontuario" activeTab="playground" showPlayground />
      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 px-5 pt-6 sm:max-w-[1100px] sm:px-10 lg:max-w-[1360px]">
        <PlaygroundAssessmentIndexList rows={rows} query={q ?? ""} totalCount={all.length} />
      </div>
    </main>
  );
}
