import { redirect } from "next/navigation";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { requireStaff } from "@/lib/require-staff";
import { createClient } from "@/lib/supabase/server";
import { todayInTimeZone } from "@/lib/timezone";
import { carregarPainel } from "@/lib/asaas/painel";
import { comparativoAbsoluto, comparativoPct, rotuloPrazo, taxaAtraso, type Comparativo } from "@/lib/asaas/painel-pure";
import { ParticularesTabs } from "../particulares-tabs";

export const dynamic = "force-dynamic";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const TOM: Record<Comparativo["tom"], string> = { bom: "var(--status-realizada)", ruim: "var(--status-falta)", neutro: "var(--color-neutral-600)" };

function Kpi({ titulo, valor, comparativo }: { titulo: string; valor: string; comparativo: Comparativo }) {
  return (
    <div className="rounded-xl border p-5 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
      <p className="mb-1 text-sm font-semibold text-ink-faint">{titulo}</p>
      <p className="tabular-figure text-3xl font-bold" style={{ fontFamily: "var(--font-heading)" }}>
        {valor}
      </p>
      <p className="mt-1 text-xs font-semibold" style={{ color: TOM[comparativo.tom] }}>
        {comparativo.texto}
      </p>
    </div>
  );
}

export default async function PainelRecebimentosPage() {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) redirect("/supervisao");

  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const painel = await carregarPainel(await createClient(), hoje);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <PageHeader hideTitle title="Particular" />
        <ParticularesTabs active="painel" />

        {!painel ? (
          <p className="mt-6 text-sm text-ink-soft">Os números de recebimentos ainda não foram ativados. Peça para ativar e volte aqui.</p>
        ) : (
          <>
            <section aria-label="Resumo do mês" className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi titulo="Recebido no mês" valor={brl(painel.mes.recebido)} comparativo={comparativoPct(painel.mes.recebido, painel.mes.recebido_mes_anterior, "maior")} />
              <Kpi
                titulo="Em atraso"
                valor={`${Math.round(taxaAtraso(painel.mes.em_atraso, painel.mes.emitido))}% · ${brl(painel.mes.em_atraso)}`}
                comparativo={comparativoAbsoluto(
                  taxaAtraso(painel.mes.em_atraso, painel.mes.emitido),
                  painel.mes.emitido_mes_anterior == null ? null : taxaAtraso(painel.mes.em_atraso_mes_anterior ?? 0, painel.mes.emitido_mes_anterior),
                  "pp",
                  "menor",
                )}
              />
              <Kpi
                titulo="Prazo médio para pagar"
                valor={rotuloPrazo(painel.mes.dias_medios_pagamento)}
                comparativo={comparativoAbsoluto(painel.mes.dias_medios_pagamento ?? 0, painel.mes.dias_medios_pagamento == null ? null : painel.mes.dias_medios_mes_anterior, "dias", "menor")}
              />
              <Kpi
                titulo="Saldo no Asaas"
                valor={painel.saldo == null ? "—" : brl(painel.saldo)}
                comparativo={{ texto: `A receber das famílias: ${brl(painel.aReceber)}`, tom: "neutro" }}
              />
            </section>

            <section aria-labelledby="devedores" className="mt-8">
              <h2 id="devedores" className="mb-1 text-base font-semibold text-ink">
                Famílias com cobrança vencida
              </h2>
              {painel.devedores.length === 0 ? (
                <p className="text-sm text-ink-soft">Nenhuma cobrança vencida.</p>
              ) : (
                <ul className="divide-y" style={{ borderColor: "var(--color-divider)" }}>
                  {painel.devedores.map((d) => (
                    <li key={d.paciente} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <span className="text-sm font-semibold text-ink">{d.paciente}</span>
                      <span className="text-xs" style={{ color: "var(--status-falta)" }}>
                        {brl(d.total)} · {d.faturas} {d.faturas === 1 ? "fatura" : "faturas"} · há {d.diasEmAtraso} {d.diasEmAtraso === 1 ? "dia" : "dias"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </PageContainer>
    </main>
  );
}
