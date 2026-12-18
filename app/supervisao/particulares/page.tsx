import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { loadParticularPlanCatalog } from "@/lib/particular-plans";
import { getPatientJourneys } from "@/lib/patient-journey";
import { deltaLabel, percentOf } from "@/lib/particulares-pure";
import { Kpi } from "./kpi";
import { ChoosePackage } from "./choose-package";
import { JourneyTimeline } from "./journey-timeline";
import { ParticularesTabs } from "./particulares-tabs";
import { SessionChecklist, type ChecklistSession } from "./session-checklist";
import { addCalendarDays, monthBounds, monthStartOf } from "@/lib/period";
import { carregarSaldos } from "@/lib/particular-saldo";
import { avisoSaldo, saldoComparativo, saldoTitulo, situacaoSaldo } from "@/lib/particular-saldo-pure";
import { comportamento } from "@/lib/particular-pagamento-pure";
import { regraTexto } from "@/lib/particular-desconto-pure";
import { FormaPagamento } from "./forma-pagamento";
import { ConfirmarRecebimento } from "./confirmar-recebimento";
import { PedirAutomatico } from "./pedir-automatico";
import { CobrarAvulso } from "./cobrar-avulso";
import { todayInTimeZone } from "@/lib/timezone";

export const dynamic = "force-dynamic";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default async function ParticularesPage() {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) redirect("/supervisao");

  const supabase = await createClient();
  const admin = createAdminClient();

  const [{ data: patientRows, error }, { data: specialties }, { data: kpis }, plans] = await Promise.all([
    supabase
      .from("patients")
      .select("id, full_name, status, evaluated_at, first_session_at, private_specialties, patient_insurance!inner(is_private)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("patient_insurance.is_private", true)
      .not("status", "in", "(alta,evadido)")
      .order("full_name")
      // shortcut: sem paginação até 200 particulares, paginar quando passar disso.
      .limit(200),
    supabase.from("specialties").select("value, label").eq("clinic_id", DEV_CLINIC_ID),
    supabase.from("metabase_private_revenue_kpis").select("*").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
    loadParticularPlanCatalog(admin, true),
  ]);

  const patients = patientRows ?? [];
  const ids = patients.map((p) => p.id);
  const { monthStart, nextMonthStart } = monthBounds(todayInTimeZone(CLINIC_TIMEZONE));
  const hoje = todayInTimeZone(CLINIC_TIMEZONE);
  const prevMonthStart = monthStartOf(addCalendarDays(monthStart, -1));
  const [journeys, { data: contracts }, { data: sessionRows }, saldos, { data: billingCfg }, { data: asaasCfg }] = await Promise.all([
    getPatientJourneys(supabase, patients),
    admin
      .from("patient_contracts")
      .select("id, patient_id, monthly_fee, sessions_per_month, billing_mode, payment_method, desconto_pct, desconto_ate_dia, invoice_day, asaas_subscription_id")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("plan_type", "particular")
      .eq("status", "ativo")
      .in("patient_id", ids),
    admin
      .from("appointments")
      .select("id, patient_id, status, starts_at, discipline, auto_marked, private_settled_at")
      .in("patient_id", ids)
      // Realizadas, mais as já passadas sem check-out do terapeuta: a supervisão marca a presença na própria lista.
      .in("status", ["realizada", "agendada", "confirmada"])
      .eq("is_evaluation", false)
      .gte("starts_at", `${monthStart}T00:00:00-03:00`)
      .lt("starts_at", `${nextMonthStart}T00:00:00-03:00`)
      .lte("starts_at", new Date().toISOString())
      .order("starts_at"),
    carregarSaldos(ids, monthStart, prevMonthStart),
    admin.from("particular_billing_config").select("invoice_day, desconto_pct, desconto_ate_dia").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(),
    (admin as any).from("asaas_config").select("aceite_recorrente_ativo").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(), // eslint-disable-line @typescript-eslint/no-explicit-any
  ]);
  // Fatura aberta de quem paga na clínica: é a ação do card (confirmar recebimento). Depende dos contratos, então vem depois.
  const manualIds = (contracts ?? []).filter((c) => !comportamento(c.payment_method).emiteBoletoAsaas).map((c) => c.id);
  const { data: faturasAbertas } = manualIds.length
    ? await admin
        .from("contract_invoices")
        .select("id, contract_id, amount, due_date, desconto_pct, desconto_ate")
        .in("contract_id", manualIds)
        .in("status", ["pendente", "atrasado"])
        .order("due_date")
    : { data: [] };
  const faturaByContract = new Map<string, NonNullable<typeof faturasAbertas>[number]>();
  for (const f of faturasAbertas ?? []) if (!faturaByContract.has(f.contract_id)) faturaByContract.set(f.contract_id, f);

  const contractByPatient = new Map((contracts ?? []).map((c) => [c.patient_id, c]));
  const labelOf = new Map((specialties ?? []).map((s) => [s.value, s.label]));
  // Urgência: sem pacote, depois com fatura em aberto, depois o resto.
  const urgencia = (id: string) => {
    const c = contractByPatient.get(id);
    return !c ? 0 : faturaByContract.has(c.id) ? 1 : 2;
  };
  const ordered = [...patients].sort((a, b) => urgencia(a.id) - urgencia(b.id));

  const sessionsByPatient = new Map<string, ChecklistSession[]>();
  for (const a of sessionRows ?? []) {
    const d = new Date(a.starts_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: CLINIC_TIMEZONE });
    const list = sessionsByPatient.get(a.patient_id) ?? [];
    list.push({ id: a.id, label: `${d} · ${(labelOf.get(a.discipline) ?? a.discipline)}`, auto: a.auto_marked, settled: !!a.private_settled_at, semCheckout: a.status !== "realizada" });
    sessionsByPatient.set(a.patient_id, list);
  }

  const expected = Number(kpis?.expected_month ?? 0);
  const billed = Number(kpis?.billed_month ?? 0);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <PageHeader hideTitle title="Particular" />
        <ParticularesTabs active="pacientes" />

        {/* Monitor 27": lista à esquerda, resumo fixo à direita (sem rolar para ver os números). */}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <aside className="flex flex-col gap-3 xl:sticky xl:top-4 xl:order-2">
          <Kpi
            label="Pacientes particulares"
            value={String(kpis?.patients ?? patients.length)}
            compare={deltaLabel(Number(kpis?.patients ?? 0), Number(kpis?.patients_prev_month ?? 0))}
          />
          <Kpi label="Esperado por mês" value={money(expected)} compare={deltaLabel(expected, Number(kpis?.billed_prev_month ?? 0))} />
          <Kpi label="Faturado no mês" value={money(billed)} compare={`${percentOf(billed, expected)}% do esperado`} />
          <details className="card">
            <summary className="cursor-pointer text-sm font-semibold">Ver planos e valores</summary>
            <ul className="mt-2 text-sm text-ink-soft">
              {plans.map((p) => (
                <li key={p.code}>
                  {p.name}: {p.sessions} sessões/mês · {money(p.price)}
                </li>
              ))}
            </ul>
          </details>
        </aside>

        <div className="flex min-w-0 flex-col gap-3 xl:order-1">
        {error && <p role="alert">Não foi possível carregar a lista. Recarregue a página.</p>}
        {!error && patients.length === 0 && (
          <p className="text-sm text-ink-soft">Nenhum particular ainda. A recepção marca &quot;Particular&quot; no cadastro.</p>
        )}

        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {ordered.map((p) => {
            const contract = contractByPatient.get(p.id);
            const closed = p.private_specialties.map((v) => labelOf.get(v) ?? v);
            const plan = contract && plans.find((x) => x.sessions === contract.sessions_per_month);
            const saldo = contract?.billing_mode === "pacote" ? saldos.get(p.id) : undefined;
            const aviso = saldo ? avisoSaldo(saldo.saldo) : null;
            const fatura = contract && faturaByContract.get(contract.id);
            const regraPct = contract?.desconto_pct ?? billingCfg?.desconto_pct ?? null;
            const regraDia = contract?.desconto_ate_dia ?? billingCfg?.desconto_ate_dia ?? null;
            return (
              <li key={p.id} className="card grid gap-3 md:grid-cols-[1.2fr_1.2fr_auto] md:items-center">
                <div>
                  <Link href={`/supervisao/prontuario-unificado?p=${p.id}`} className="font-bold text-ink">
                    {p.full_name}
                  </Link>
                  <p className="text-xs text-ink-soft">
                    {closed.length ? closed.join(" · ") : "Especialidades não marcadas: peça à recepção"}
                  </p>
                  {saldo && (
                    <div className="mt-1 text-xs">
                      <p className="font-semibold text-ink">{saldoTitulo(saldo.saldo)}</p>
                      <p className="text-ink-soft">▸ {saldoComparativo(saldo.comprado, saldo.consumido, saldo.consumidoMesAnterior)}</p>
                      {aviso && (
                        <p className="font-semibold" style={{ color: situacaoSaldo(saldo.saldo) === "acabando" ? "var(--status-pendente, inherit)" : "var(--status-falta)" }}>
                          {aviso}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <JourneyTimeline detail={journeys.get(p.id)!} firstSessionAt={p.first_session_at} />
                {contract ? (
                  <div className="text-right">
                    <p className="font-bold tabular-nums text-ink">{money(Number(contract.monthly_fee))}/mês</p>
                    <p className="text-xs text-ink-soft">
                      Vence dia {contract.invoice_day}
                      {regraPct && regraDia ? ` · ${regraTexto(Number(regraPct), Number(regraDia))}` : ""}
                    </p>
                    {/* Uma ação primária por estado; o resto fica em "Mais". */}
                    {fatura ? (
                      <ConfirmarRecebimento
                        fatura={{ id: fatura.id, amount: Number(fatura.amount), descontoPct: fatura.desconto_pct == null ? null : Number(fatura.desconto_pct), descontoAte: fatura.desconto_ate, vencimento: fatura.due_date }}
                        hoje={hoje}
                        rotulo={comportamento(contract.payment_method).rotulo}
                      />
                    ) : (
                      <a href={`/api/arquivos/contrato/${contract.id}`} target="_blank" rel="noreferrer" className="btn btn-primary mt-2 min-h-11 text-xs">
                        Emitir contrato
                      </a>
                    )}
                    <details className="mt-2 text-left">
                      <summary className="flex min-h-11 cursor-pointer items-center justify-end text-xs font-semibold text-ink-soft">Mais</summary>
                      <Link href="/supervisao/contratos" className="block py-2 text-xs">
                        {plan ? `Pacote ${plan.name}: ver contrato` : "Ver contrato"}
                      </Link>
                      <FormaPagamento contractId={contract.id} atual={contract.payment_method} aceiteRecorrenteAtivo={!!asaasCfg?.aceite_recorrente_ativo} />
                      {contract.payment_method === "link_recorrente" && (
                        <PedirAutomatico contractId={contract.id} ativo={!!contract.asaas_subscription_id} liberado={!!asaasCfg?.aceite_recorrente_ativo} />
                      )}
                    </details>
                  </div>
                ) : (
                  <ChoosePackage patientId={p.id} plans={plans} diaPadrao={billingCfg?.invoice_day ?? 10} />
                )}
                {contract && <SessionChecklist sessions={sessionsByPatient.get(p.id) ?? []} perMonth={contract.sessions_per_month} />}
                <div className="md:col-span-3">
                  <CobrarAvulso patientId={p.id} />
                </div>
              </li>
            );
          })}
        </ul>
        </div>
        </div>
      </PageContainer>
    </main>
  );
}
