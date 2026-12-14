import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { billingUser, loadBillingBoard } from "@/lib/portal-billing";
import { defaultBillingMonth } from "@/lib/portal-billing-pure";
import { todayInClinic } from "@/lib/autorizacoes/load-board";
import { BillingList } from "./billing-list";

export const dynamic = "force-dynamic";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Cobrança no portal do plano (IASEP/Conecta) pelo robô: as guias com sessões realizadas no mês
 * e ainda não cobradas. O robô faz a "Guia de Faturamento de SP/SADT" no portal (6 passos) e
 * guarda aqui o número da guia de cobrança. Regras: lib/portal-billing-pure.ts.
 */
export default async function CobrancaPortalPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const me = await billingUser(supabase);
  if (!me) redirect("/faturamento");

  const month = mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : defaultBillingMonth(todayInClinic());
  const board = await loadBillingBoard(me.clinicId, month);
  const [y, m] = month.split("-").map(Number);

  return (
    <PageContainer>
      <PageHeader
        title="Cobrança no portal"
        context={
          <span className="inline-flex items-center gap-3">
            <Link href={`/faturamento/portal?mes=${shiftMonth(month, -1)}`} className="btn btn-ghost btn-sm" aria-label="Mês anterior">
              <ChevronLeft size={18} aria-hidden="true" />
            </Link>
            <span className="font-semibold text-ink">
              IASEP · {MONTHS[m - 1]} de {y}
            </span>
            <Link href={`/faturamento/portal?mes=${shiftMonth(month, 1)}`} className="btn btn-ghost btn-sm" aria-label="Próximo mês">
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </span>
        }
      />
      <BillingList month={month} guides={board.guides} agentOnline={board.agentOnline} />
    </PageContainer>
  );
}
