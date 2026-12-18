import Link from "next/link";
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
import { Kpi } from "../kpi";

export const dynamic = "force-dynamic";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export default async function PainelRecebimentosPage() {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) redirect("/supervisao");

  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const painel = await carregarPainel(await createClient(), hoje);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <PageHeader hideTitle title="Particular" />
        <ParticularesTabs active="painel" pendencias={painel?.devedores.length ?? 0} />

        {!painel ? (
          <p className="mt-6 text-sm text-ink-soft">Os números de recebimentos ainda não foram ativados. Peça para ativar e volte aqui.</p>
        ) : (
          <>
            <section aria-label="Resumo do mês" className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label="Recebido no mês" value={brl(painel.mes.recebido)} cmp={comparativoPct(painel.mes.recebido, painel.mes.recebido_mes_anterior, "maior")} />
              <Kpi
                label="Em atraso"
                value={`${Math.round(taxaAtraso(painel.mes.em_atraso, painel.mes.emitido))}% · ${brl(painel.mes.em_atraso)}`}
                cmp={comparativoAbsoluto(
                  taxaAtraso(painel.mes.em_atraso, painel.mes.emitido),
                  painel.mes.emitido_mes_anterior == null ? null : taxaAtraso(painel.mes.em_atraso_mes_anterior ?? 0, painel.mes.emitido_mes_anterior),
                  "pp",
                  "menor",
                )}
              />
              <Kpi
                label="Prazo médio para pagar"
                value={rotuloPrazo(painel.mes.dias_medios_pagamento)}
                cmp={comparativoAbsoluto(painel.mes.dias_medios_pagamento ?? 0, painel.mes.dias_medios_pagamento == null ? null : painel.mes.dias_medios_mes_anterior, "dias", "menor")}
              />
              <Kpi
                label="Saldo no Asaas"
                value={painel.saldo == null ? "—" : brl(painel.saldo)}
                cmp={{ texto: `A receber das famílias: ${brl(painel.aReceber)}`, tom: "neutro" }}
              />
            </section>

            <section aria-labelledby="devedores" className="mt-8">
              <h2 id="devedores" className="mb-2 text-base font-semibold text-ink">
                Cobranças vencidas
              </h2>
              {painel.devedores.length === 0 ? (
                <p className="text-sm text-ink-soft">Nenhuma cobrança vencida. Tudo em dia.</p>
              ) : (
                <ul className="m-0 list-none divide-y p-0" style={{ borderColor: "var(--color-divider)" }}>
                  {painel.devedores.map((d) => (
                    <li key={d.paciente} className="flex flex-wrap items-center justify-between gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">{d.paciente}</span>
                        <span className="block text-xs font-semibold" style={{ color: "var(--color-status-negative-text)" }}>
                          {brl(d.total)} · {d.faturas} {d.faturas === 1 ? "fatura" : "faturas"} · há {d.diasEmAtraso} {d.diasEmAtraso === 1 ? "dia" : "dias"}
                        </span>
                      </span>
                      <Link href="/supervisao/contratos" className="btn btn-secondary min-h-11 text-xs">
                        Dar baixa
                      </Link>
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
