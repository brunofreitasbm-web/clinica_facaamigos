import { PageHeader } from "@/components/page-header";
import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { BonusProgressCard } from "@/components/bonus-progress-card";
import { PainelDestaques } from "@/components/destaques/painel";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getMyBonusProgress } from "@/lib/bonus-progress";

export const dynamic = "force-dynamic";

/**
 * Auto-acompanhamento de bonificação do Faturamento — mesmo motor de
 * app/terapeuta/metricas (lib/bonus-progress.ts), amarrado ao cargo
 * "faturamento".
 */
export default async function FaturamentoMetricasPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || (profile.role !== "faturamento" && profile.role !== "gestor")) {
    redirect("/");
  }

  const progress = await getMyBonusProgress(supabase, DEV_CLINIC_ID, "faturamento");

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      <PageContainer className="max-w-[720px]">
        <PageHeader
          title="Destaques"
          hideTitle
          description="Quem se destacou no mês e o seu próprio resultado, que só você e o gestor veem."
        />
        <PainelDestaques profileId={profile.id} />
        {progress.hasRuleSet && <BonusProgressCard progress={progress} />}
      </PageContainer>
    </div>
  );
}
