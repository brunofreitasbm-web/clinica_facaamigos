import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { billingUser, loadBillingPage } from "@/lib/portal-billing";
import { ManualBilling } from "./manual-billing";
import { RecentJobs } from "./recent-jobs";

export const dynamic = "force-dynamic";

/**
 * Cobrança no portal do plano (IASEP/Conecta) pelo robô, pelo número das guias impressas.
 * Quem assina é o supervisor de cada terapia; o robô faz a "Guia de Faturamento de SP/SADT"
 * (6 passos) e guarda aqui o número da guia de cobrança. Regras: lib/portal-billing-pure.ts.
 * (A cobrança a partir das sessões da agenda, buildBillingGuides, fica fora da tela: quem
 * assina no portal não é quem atendeu na agenda.)
 */
export default async function CobrancaPortalPage() {
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) redirect("/faturamento");
  const page = await loadBillingPage(me.clinicId);

  return (
    <PageContainer>
      <PageHeader title="Cobrança no portal" context="IASEP" />
      {!page.agentOnline && (
        <p role="status" className="m-0 rounded-2xl border border-status-negative-text bg-white px-4 py-3 text-sm font-semibold text-status-negative-text">
          Robô da cobrança desligado: ligue o robô do computador que faz as cobranças (com FAZ_COBRANCA=1 no .env dele).
        </p>
      )}
      <ManualBilling therapists={page.therapists} />
      <RecentJobs jobs={page.recent} alsoWorking={false} />
    </PageContainer>
  );
}
