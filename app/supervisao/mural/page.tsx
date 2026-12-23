import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { parseMuralTab } from "@/lib/mural-supervisao-pure";
import { loadMuralSupervisaoData } from "@/lib/mural-supervisao-data";
import { MuralHub } from "@/app/gestor/mural/mural-hub";

export const dynamic = "force-dynamic";

export default async function SupervisaoMuralPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string }>;
}) {
  const [{ aba }, data] = await Promise.all([searchParams, loadMuralSupervisaoData()]);

  return (
    <PageContainer>
      <PageHeader title="Mural da família" hideTitle />
      <MuralHub module="supervisao" initialTab={parseMuralTab(aba)} data={data} />
    </PageContainer>
  );
}
