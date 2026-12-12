import type { SupabaseClient } from "@supabase/supabase-js";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { todayInClinic } from "@/lib/autorizacoes/load-board";
import { buildKpis, monthLabel, mostDenied, previousMonth, type ItemRow, type Kpi, type MonthlyRow } from "@/lib/autorizacoes/painel-pure";

export const dynamic = "force-dynamic";

const TONE: Record<Kpi["tone"], string> = {
  bom: "text-status-positive-text",
  ruim: "text-status-negative-text",
  neutro: "text-ink-soft",
};

/**
 * Painel "Autorizações do plano": o que o robô enviou ao plano e como o plano respondeu,
 * mês a mês. Lê as views metabase_autorizacoes_robo_* (migration 20261210120000) com o
 * client de sessão; a RLS de portal_robot_jobs limita à clínica do gestor.
 */
export default async function AutorizacoesPainelPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes: asked } = await searchParams;
  const current = `${todayInClinic().slice(0, 7)}-01`;
  const mes = asked && /^\d{4}-\d{2}$/.test(asked) ? `${asked}-01` : current;
  const prev = previousMonth(mes);

  const db = (await createClient()) as unknown as SupabaseClient;
  const [monthly, items] = await Promise.all([
    db.from("metabase_autorizacoes_robo_mensal").select("mes, enviadas, respondidas, autorizadas, parciais, negadas, sem_resposta, dias_ate_resposta").in("mes", [mes, prev]),
    db.from("metabase_autorizacoes_robo_itens").select("mes, codigo, descricao, pedidas, negadas").in("mes", [mes, prev]),
  ]);
  const missing = Boolean(monthly.error || items.error);
  const rows = ((monthly.data ?? []) as MonthlyRow[]).map((r) => ({ ...r, dias_ate_resposta: r.dias_ate_resposta === null ? null : Number(r.dias_ate_resposta) }));
  const kpis = buildKpis(rows, mes);
  const denied = mostDenied((items.data ?? []) as ItemRow[], mes);
  const nextMonth = (() => {
    const [y, m] = mes.split("-").map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  })();

  return (
    <div className="flex flex-1 flex-col bg-canvas">
      <PageContainer>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">Autorizações do plano · {monthLabel(mes)}</h1>
            <p className="text-sm text-ink-soft">Guias que o robô enviou ao plano no mês e como o plano respondeu, comparadas com {monthLabel(prev)}.</p>
          </div>
          <nav aria-label="Mês" className="flex gap-3 text-sm font-bold">
            <a href={`?mes=${prev.slice(0, 7)}`} className="text-ink underline-offset-2 hover:underline">
              ← {monthLabel(prev)}
            </a>
            {mes !== current && (
              <a href={`?mes=${nextMonth}`} className="text-ink underline-offset-2 hover:underline">
                {monthLabel(`${nextMonth}-01`)} →
              </a>
            )}
          </nav>
        </div>

        {missing ? (
          <div className="rounded-lg border border-paper-line bg-paper p-6 text-sm text-ink-soft shadow-sm">
            O painel ainda não foi ativado no banco: falta aplicar a migration <code>20261210120000_metabase_autorizacoes_robo</code> no Supabase.
          </div>
        ) : (
          <>
            <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {kpis.map((k) => (
                <li key={k.key} className="flex flex-col gap-1 rounded-lg border border-paper-line bg-paper p-5 shadow-sm">
                  <h2 className="m-0 text-sm font-semibold text-ink">{k.label}</h2>
                  <p className="m-0 text-3xl font-bold text-ink">{k.value}</p>
                  <p className={`m-0 text-sm font-semibold ${TONE[k.tone]}`}>{k.comparison}</p>
                </li>
              ))}
            </ul>

            <section className="flex flex-col gap-3">
              <h2 className="m-0 text-xl font-bold text-ink">Terapias mais negadas em {monthLabel(mes)}</h2>
              <div className="overflow-x-auto rounded-lg border border-paper-line bg-paper shadow-sm">
                <table className="w-full text-sm">
                  <thead className="border-b border-paper-line bg-paper-subtle text-left text-xs font-semibold uppercase tracking-wider text-ink-soft">
                    <tr>
                      <th className="px-4 py-3">Terapia</th>
                      <th className="px-4 py-3">Negadas</th>
                      <th className="px-4 py-3">Em {monthLabel(prev)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {denied.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-ink-soft">
                          Nenhuma terapia negada neste mês.
                        </td>
                      </tr>
                    ) : (
                      denied.map((d) => (
                        <tr key={d.codigo} className="border-b border-paper-line last:border-b-0">
                          <td className="px-4 py-3 text-ink">
                            {d.descricao} <span className="text-ink-soft">({d.codigo})</span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-ink">
                            {d.negadas} de {d.pedidas} ({d.taxa}%)
                          </td>
                          <td className="px-4 py-3 text-ink-soft">{d.antes}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </PageContainer>
    </div>
  );
}
