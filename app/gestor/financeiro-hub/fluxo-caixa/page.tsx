import { createClient } from "@/lib/supabase/server";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { FinanceiroHubSubnav } from "@/components/financeiro-hub-subnav";
import { FinanceHubMonthPicker } from "@/components/finance-hub-month-picker";
import { getConsolidatedFinancials } from "@/lib/finance-hub/dre";
import { resolveMonthParam, monthLabel } from "@/lib/finance-hub/month";
import { previousMonthStartOf } from "@/lib/period";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";

export const dynamic = "force-dynamic";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export default async function FluxoCaixaPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const competenceMonth = resolveMonthParam(mes);
  const supabase = await createClient();
  const [rows, previousRows] = await Promise.all([
    getConsolidatedFinancials(supabase, competenceMonth),
    getConsolidatedFinancials(supabase, previousMonthStartOf(competenceMonth).slice(0, 7)),
  ]);

  const caixa = (list: typeof rows) => {
    const operacional = list.reduce((s, r) => s + r.entradaCaixaOperacional - r.saidaCaixaOperacional, 0);
    const financiamento = list.reduce((s, r) => s + r.aportesSocios - r.retiradasSocios, 0);
    return { operacional, financiamento, movimento: operacional + financiamento };
  };
  const { operacional, financiamento, movimento: totalMovimento } = caixa(rows);
  const previous = caixa(previousRows);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <FinanceiroHubSubnav activeTab="fluxo-caixa" mes={competenceMonth} />

      <PageHeader
        hideTitle
        title="Fluxo de Caixa"
        context={monthLabel(competenceMonth)}
        actions={<FinanceHubMonthPicker basePath="/gestor/financeiro-hub/fluxo-caixa" mes={competenceMonth} />}
      />
      <PageContainer>

        <section className="grid grid-cols-2 gap-6 pt-8 sm:grid-cols-3">
          <KpiCard
            label="Caixa operacional"
            value={currency.format(operacional)}
            caption="entradas − saídas do dia a dia"
            comparison={computeVariation(operacional, previous.operacional, { reference: "mês anterior" })}
          />
          <KpiCard
            label="Financiamento (sócios)"
            value={currency.format(financiamento)}
            caption="aportes − retiradas"
            comparison={computeVariation(financiamento, previous.financiamento, { reference: "mês anterior", higherIsBetter: null })}
          />
          <KpiCard
            label="Variação de caixa no mês"
            value={currency.format(totalMovimento)}
            valueClassName={totalMovimento >= 0 ? "text-status-positive-text" : "text-status-negative-text"}
            caption="operacional + financiamento"
            comparison={computeVariation(totalMovimento, previous.movimento, { reference: "mês anterior" })}
          />
        </section>

        <section className="pt-8 overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Fluxo de caixa</th>
                {rows.map((r) => (
                  <th key={r.unit.id} style={{ textAlign: "right" }}>
                    {r.unit.nome}
                  </th>
                ))}
                <th style={{ textAlign: "right" }}>Consolidado</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={rows.length + 2} style={{ fontWeight: 700, paddingTop: 16 }}>
                  Atividades operacionais
                </td>
              </tr>
              <CashLine label="(+) Entradas de caixa" rows={rows} pick={(r) => r.entradaCaixaOperacional} />
              <CashLine label="(–) Saídas de caixa" rows={rows} pick={(r) => -r.saidaCaixaOperacional} />
              <CashLine
                label="= Caixa operacional líquido"
                rows={rows}
                pick={(r) => r.entradaCaixaOperacional - r.saidaCaixaOperacional}
                strong
              />
              <tr>
                <td colSpan={rows.length + 2} style={{ fontWeight: 700, paddingTop: 16 }}>
                  Atividades de financiamento
                </td>
              </tr>
              <CashLine label="(+) Aportes de sócios" rows={rows} pick={(r) => r.aportesSocios} />
              <CashLine label="(–) Retiradas de sócios" rows={rows} pick={(r) => -r.retiradasSocios} />
              <CashLine
                label="= Caixa de financiamento líquido"
                rows={rows}
                pick={(r) => r.aportesSocios - r.retiradasSocios}
                strong
              />
              <tr>
                <td style={{ fontWeight: 800, paddingTop: 16 }}>Variação de caixa no mês</td>
                {rows.map((r) => (
                  <td key={r.unit.id} style={{ textAlign: "right", fontWeight: 800, paddingTop: 16 }} className="tabular-figure">
                    {currency.format(
                      r.entradaCaixaOperacional - r.saidaCaixaOperacional + r.aportesSocios - r.retiradasSocios
                    )}
                  </td>
                ))}
                <td style={{ textAlign: "right", fontWeight: 800, paddingTop: 16 }} className="tabular-figure">
                  {currency.format(totalMovimento)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="card-body pt-4" style={{ opacity: 0.75 }}>
            Não há atividades de investimento modeladas automaticamente (compra de equipamento, empréstimos
            tomados/quitados) — lance qualquer valor desse tipo em Lançamentos Manuais &gt; Ajuste, com a nota
            explicando o quê.
          </p>
        </section>
      </PageContainer>
    </main>
  );
}

function CashLine({
  label,
  rows,
  pick,
  strong,
}: {
  label: string;
  rows: Awaited<ReturnType<typeof getConsolidatedFinancials>>;
  pick: (r: Awaited<ReturnType<typeof getConsolidatedFinancials>>[number]) => number;
  strong?: boolean;
}) {
  const total = rows.reduce((s, r) => s + pick(r), 0);
  return (
    <tr style={strong ? { fontWeight: 700 } : undefined}>
      <td>{label}</td>
      {rows.map((r) => (
        <td key={r.unit.id} style={{ textAlign: "right" }} className="tabular-figure">
          {currency.format(pick(r))}
        </td>
      ))}
      <td style={{ textAlign: "right" }} className="tabular-figure">
        {currency.format(total)}
      </td>
    </tr>
  );
}
