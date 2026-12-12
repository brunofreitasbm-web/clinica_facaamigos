import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { currentMonthRange } from "@/app/gestor/data";
import { getRepasseRows, getGlosaRows, getFinanceiroKpis, getRevenueByMonth, getRepasseByTier } from "./data";
import { getGlosaBreakdown } from "@/lib/glosa-analytics";
import { FinanceiroTabs } from "./financeiro-tabs";
import { PageContainer } from "@/components/page-container";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";

export const dynamic = "force-dynamic";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default async function GestorFinanceiroPage() {
  const supabase = await createClient();

  const { competenceMonth } = currentMonthRange();
  // Tudo o que não depende de outra consulta sai junto; só os KPIs esperam repasses e glosas.
  const [{ rows: repasseRows, totalOpenPayout }, glosaRows, revenueByMonth, glosaBreakdown] = await Promise.all([
    getRepasseRows(supabase, DEV_CLINIC_ID),
    getGlosaRows(supabase, DEV_CLINIC_ID),
    getRevenueByMonth(supabase, DEV_CLINIC_ID),
    getGlosaBreakdown(supabase, DEV_CLINIC_ID),
  ]);
  const kpis = await getFinanceiroKpis(supabase, DEV_CLINIC_ID, totalOpenPayout, glosaRows);
  const tierBars = getRepasseByTier(repasseRows);

  const maxMonth = Math.max(...revenueByMonth.map((m) => m.ok + m.glosa), 1);
  const maxTier = Math.max(...tierBars.map((t) => t.amount), 1);

  return (
    <main className="flex flex-1 flex-col pb-8">
      <PageContainer fullBleed>
      <PageHeader title="Repasses e glosas" hideTitle />

      <section className="grid grid-cols-2 gap-6 pt-8 sm:grid-cols-4">
        <KpiCard
          label="Receita bruta"
          value={currency.format(kpis.receitaBruta)}
          caption="faturado no mês"
          comparison={computeVariation(kpis.receitaBruta, kpis.previous.receitaBruta, { reference: "mês anterior" })}
        />
        <KpiCard
          label="Repasses a pagar"
          value={currency.format(kpis.repassesAPagar)}
          caption="competência aberta"
          comparison={computeVariation(null, null, { higherIsBetter: false })}
        />
        <KpiCard
          label="Glosas em aberto"
          value={currency.format(kpis.glosasEmAberto)}
          caption="não recuperadas"
          comparison={computeVariation(null, null, { higherIsBetter: false })}
        />
        <KpiCard
          label="Prazo médio de recebimento"
          value={kpis.dsoMedioDias != null ? `${kpis.dsoMedioDias}d` : "—"}
          caption="dias do envio da cobrança até o pagamento"
          comparison={computeVariation(kpis.dsoMedioDias, kpis.previous.dsoMedioDias, { reference: "mês anterior", higherIsBetter: false })}
        />
      </section>

      <section className="pt-10">
        <FinanceiroTabs repasseRows={repasseRows} glosaRows={glosaRows} glosaBreakdown={glosaBreakdown} competenceMonth={competenceMonth} />
      </section>

      <section className="grid grid-cols-1 gap-15 pt-14 lg:grid-cols-2">
        <div>
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            Receita por plano de saúde · 6 meses
          </h6>
          <div className="flex items-end gap-4" style={{ height: 160 }}>
            {revenueByMonth.length > 0 ? (
              revenueByMonth.map((m) => (
                <div key={m.label} className="flex flex-1 flex-col items-center justify-end gap-2" style={{ height: "100%" }}>
                  <div className="flex w-full flex-col-reverse" style={{ height: 120 }}>
                    <span
                      style={{
                        width: "100%",
                        height: `${((m.ok / maxMonth) * 120).toFixed(1)}px`,
                        background: "var(--color-accent)",
                        borderRadius: "var(--radius-sm) var(--radius-sm) 0 0",
                      }}
                    />
                    <span
                      style={{
                        width: "100%",
                        height: `${((m.glosa / maxMonth) * 120).toFixed(1)}px`,
                        background: "var(--status-falta)",
                      }}
                    />
                  </div>
                  <span className="text-xs text-ink-faint capitalize">{m.label}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-soft">
                Nenhuma competência de faturamento aberta ainda.{" "}
                <Link href="/faturamento/competencias" className="font-semibold underline">
                  Abrir uma competência
                </Link>
              </p>
            )}
          </div>
        </div>
        <div>
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            Composição do repasse por faixa
          </h6>
          <div className="flex flex-col gap-3">
            {tierBars.length > 0 ? (
              tierBars.map((t) => (
                <div key={t.tier} className="grid grid-cols-[100px_1fr_90px] items-center gap-3 text-sm">
                  <span className="truncate">{t.tier}</span>
                  <span style={{ background: "var(--color-divider)", borderRadius: "var(--radius-sm)", height: 10 }}>
                    <span
                      style={{
                        display: "block",
                        height: "100%",
                        width: `${Math.max(4, (t.amount / maxTier) * 100)}%`,
                        background: "var(--color-accent-2)",
                        borderRadius: "var(--radius-sm)",
                      }}
                    />
                  </span>
                  <span className="tabular-figure text-right">{currency.format(t.amount)}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-faint">Nenhum repasse calculado neste mês.</p>
            )}
          </div>
        </div>
      </section>
      </PageContainer>
    </main>
  );
}
