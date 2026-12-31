import { redirect } from "next/navigation";
import { semesterInfo, semesterLabel } from "@/lib/contract-semester-pure";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { NewContractDialog } from "./new-contract-dialog";
import { EmitirNotaButton } from "./nfse-button";
import { CpfResponsavel, type ResponsavelNota } from "./cpf-responsavel";
import { BoletoButton, GenerateInvoiceButton, MarkInvoicePaidButton, NovaDataButton, EstornarButton } from "./invoice-actions";
import { PageContainer } from "@/components/page-container";
import { ParticularesTabs } from "../particulares/particulares-tabs";
import { Kpi } from "../particulares/kpi";
import { deltaLabel } from "@/lib/particulares-pure";
import { loadParticularPlanCatalog } from "@/lib/particular-plans";
import { todayInTimeZone } from "@/lib/timezone";
import { monthBounds, overdueInvoices, daysLate } from "@/lib/invoice-overdue-pure";
import { PageHeader } from "@/components/page-header";
import { maskCpf } from "@/lib/masks";
import { AMBIENTE } from "@/lib/nfse/dps";
import Link from "next/link";

export const dynamic = "force-dynamic";

function formatCurrency(val: number) {
  return val.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const PLAN_LABEL: Record<string, string> = {
  particular: "Particular Puro",
  reembolso_assistido: "Reembolso Assistido",
  coparticipacao: "Co-participação",
};

const INVOICE_STATUS_TAG: Record<string, string> = {
  pendente: "st-agendada",
  pago: "st-realizada",
  atrasado: "st-falta",
  cancelado: "st-cancelada",
};

export default async function SupervisaoContratosPage() {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) redirect("/supervisao");

  const admin = createAdminClient();

  const [{ data: contractRows }, { data: allPatients }, plans] = await Promise.all([
    admin
      .from("patient_contracts")
      .select("id, plan_type, monthly_fee, payment_day, status, start_date, end_date, patient_id, patients(full_name, cpf)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("created_at", { ascending: false }),
    admin
      .from("patients")
      .select("id, full_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("full_name", { ascending: true }),
    loadParticularPlanCatalog(admin, true),
  ]);

  const { data: asaasConfig } = await (admin as any).from("asaas_config").select("ambiente").eq("clinic_id", DEV_CLINIC_ID).maybeSingle(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const contracts = contractRows ?? [];
  const contractIds = contracts.map((c) => c.id);

  type InvoiceRow = {
    id: string;
    contract_id: string;
    due_date: string;
    amount: number;
    status: string;
    paid_at: string | null;
    boleto_url: string | null;
    invoice_url: string | null;
    pix_code: string | null;
    asaas_error: string | null;
    paid_method: string | null;
    nfse_auto_error: string | null;
  };

  const [{ data: invoiceRowsRaw }, { data: responsaveisRaw }] = contractIds.length
    ? await Promise.all([
        admin
          .from("contract_invoices")
          .select("id, contract_id, due_date, amount, status, paid_at, boleto_url, invoice_url, pix_code, asaas_error, paid_method, nfse_auto_error")
          .in("contract_id", contractIds)
          .order("due_date", { ascending: false }),
        admin
          .from("guardians")
          .select("id, patient_id, full_name, cpf")
          .eq("is_financial", true)
          .in("patient_id", contracts.filter((c) => c.plan_type === "particular").map((c) => c.patient_id))
          .order("id"),
      ])
    : [{ data: [] as InvoiceRow[] }, { data: [] }];

  // Quem recebe a nota: o responsável financeiro com CPF; sem nenhum com CPF, o primeiro, para preencher aqui.
  const responsavelPorPaciente = new Map<string, ResponsavelNota>();
  for (const g of responsaveisRaw ?? []) {
    if (responsavelPorPaciente.get(g.patient_id)?.cpfMascarado) continue;
    if (!g.cpf && responsavelPorPaciente.has(g.patient_id)) continue;
    responsavelPorPaciente.set(g.patient_id, { id: g.id, nome: g.full_name, cpfMascarado: maskCpf(g.cpf) });
  }
  const responsavelPorContrato = new Map(contracts.map((c) => [c.id, responsavelPorPaciente.get(c.patient_id)]));

  const invoiceRows = invoiceRowsRaw ?? [];

  const invoicesByContract = new Map<string, InvoiceRow[]>();
  for (const inv of invoiceRows) {
    const list = invoicesByContract.get(inv.contract_id) ?? [];
    list.push(inv);
    invoicesByContract.set(inv.contract_id, list);
  }

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const { monthStart, nextMonthStart } = monthBounds(today);

  const activeContracts = contracts.filter((c) => c.status === "ativo");
  const totalMonthlyFee = activeContracts.reduce((sum, c) => sum + Number(c.monthly_fee), 0);

  // Comparativo: contratos que já existiam no começo do mês (aproximação, sem histórico de cancelamento).
  const activeAtMonthStart = activeContracts.filter((c) => c.start_date < monthStart);
  const feeAtMonthStart = activeAtMonthStart.reduce((sum, c) => sum + Number(c.monthly_fee), 0);
  const invoicesThisMonth = invoiceRows.filter((inv) => inv.due_date >= monthStart && inv.due_date < nextMonthStart && inv.status !== "cancelado");
  const pendingInvoicesThisMonth = invoiceRows.filter(
    (inv) => inv.due_date >= monthStart && inv.due_date < nextMonthStart && (inv.status === "pendente" || inv.status === "atrasado")
  );
  const pendingTotal = pendingInvoicesThisMonth.reduce((sum, inv) => sum + Number(inv.amount), 0);

  const overdue = overdueInvoices(invoiceRows, monthStart);
  const overdueTotal = overdue.reduce((sum, inv) => sum + Number(inv.amount), 0);
  const patientNameByContract = new Map(
    contracts.map((c) => {
      const p = Array.isArray(c.patients) ? c.patients[0] : c.patients;
      return [c.id, p?.full_name ?? "—"];
    })
  );

  const particulares = new Set(contracts.filter((c) => c.plan_type === "particular").map((c) => c.id));
  const pagas = invoiceRows.filter((inv) => inv.status === "pago" && particulares.has(inv.contract_id));
  type Nota = { invoice_id: string; status: string; nfse_numero: string | null; erro: string | null };
  const { data: notasRaw } = pagas.length
    ? await (admin as any).from("nfse_docs").select("invoice_id, status, nfse_numero, erro").eq("ambiente", AMBIENTE).in("invoice_id", pagas.map((i) => i.id))
    : { data: [] };
  const notaPorFatura = new Map(((notasRaw ?? []) as Nota[]).map((n) => [n.invoice_id, n]));
  const notaDeTeste = AMBIENTE !== "PRODUCAO";
  const emitida = (id: string) => notaPorFatura.get(id)?.status === "autorizada";
  const notas = [...pagas].sort((a, b) => Number(emitida(a.id)) - Number(emitida(b.id))).slice(0, 20);

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <PageContainer>
        <PageHeader hideTitle title="Particular" actions={<NewContractDialog patients={allPatients ?? []} plans={plans} />} />
        <ParticularesTabs active="contratos" pendencias={overdue.length} />

        {!asaasConfig && (
          <p className="card flex flex-wrap items-center justify-between gap-3 text-sm">
            Boleto e PIX ainda não estão ativos.
            <Link href="/supervisao/particulares/cobranca" className="btn btn-secondary min-h-11 text-xs">
              Conectar Asaas
            </Link>
          </p>
        )}

        <section aria-label="Resumo" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Kpi
            label="Contratos ativos"
            value={String(activeContracts.length)}
            compare={deltaLabel(activeContracts.length, activeAtMonthStart.length)}
          />
          <Kpi label="Receita mensal" value={formatCurrency(totalMonthlyFee)} compare={deltaLabel(totalMonthlyFee, feeAtMonthStart)} />
          <Kpi
            label="Faturas em aberto no mês"
            value={`${pendingInvoicesThisMonth.length} · ${formatCurrency(pendingTotal)}`}
            compare={`${pendingInvoicesThisMonth.length} de ${invoicesThisMonth.length} faturas do mês${overdue.length ? ` · ${overdue.length} vencida${overdue.length === 1 ? "" : "s"} antes` : ""}`}
            tom={overdue.length ? "ruim" : "neutro"}
          />
        </section>

        <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-2">
        {overdue.length > 0 && (
          <section className="card" style={{ borderColor: "var(--status-falta)", borderWidth: 1, borderStyle: "solid" }}>
            <h3 className="mb-1">Vencidas de meses anteriores</h3>
            <p className="mb-4 text-xs text-ink-faint">
              {overdue.length} fatura{overdue.length === 1 ? "" : "s"} aberta{overdue.length === 1 ? "" : "s"}, {formatCurrency(overdueTotal)} no total. Dê baixa aqui quando o pagamento chegar.
            </p>
            <table className="table w-full">
              <thead>
                <tr>
                  <th>Paciente</th>
                  <th>Venceu em</th>
                  <th>Atraso</th>
                  <th>Valor</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {overdue.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-semibold">{patientNameByContract.get(inv.contract_id) ?? "—"}</td>
                    <td className="tabular-figure text-xs">{inv.due_date.split("-").reverse().join("/")}</td>
                    <td className="tabular-figure text-xs" style={{ color: "var(--status-falta)" }}>
                      {daysLate(inv.due_date, today)} dias
                    </td>
                    <td className="tabular-figure text-sm font-bold">{formatCurrency(Number(inv.amount))}</td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <MarkInvoicePaidButton invoiceId={inv.id} />
                        <details>
                          <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-ink-soft">Mais</summary>
                          <div className="flex flex-col gap-1">
                            <BoletoButton fatura={inv} />
                            {(inv.boleto_url || inv.invoice_url) && <NovaDataButton invoiceId={inv.id} />}
                          </div>
                        </details>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {notas.length > 0 && (
          <section className="card">
            <h3 className="mb-1">Notas fiscais</h3>
            {notaDeTeste && <p className="mb-4 text-xs text-ink-faint">Ambiente de teste: estas notas não têm valor fiscal.</p>}
            <ul className="m-0 list-none divide-y p-0">
              {notas.map((inv) => {
                const responsavel = responsavelPorContrato.get(inv.contract_id);
                return (
                <li key={inv.id} className="flex flex-wrap items-center gap-4 py-2 text-sm">
                  <span className="min-w-0 flex-1 font-semibold">{patientNameByContract.get(inv.contract_id) ?? "—"}</span>
                  <span className="tabular-figure text-xs text-ink-faint">{inv.due_date.split("-").reverse().join("/")}</span>
                  <span className="tabular-figure font-bold">{formatCurrency(Number(inv.amount))}</span>
                  {emitida(inv.id) ? (
                    <span className="tag-status st-realizada">{notaDeTeste ? "Nota de teste" : "Nota"} {notaPorFatura.get(inv.id)?.nfse_numero ?? ""} emitida</span>
                  ) : responsavel && !responsavel.cpfMascarado ? (
                    <CpfResponsavel responsavel={responsavel} />
                  ) : (
                    <EmitirNotaButton teste={notaDeTeste} faturaId={inv.id} erroAnterior={notaPorFatura.get(inv.id)?.erro ?? (responsavel && inv.nfse_auto_error?.startsWith("Falta o CPF") ? null : inv.nfse_auto_error)} />
                  )}
                </li>
                );
              })}
            </ul>
          </section>
        )}
        </div>

        <section className="card">
          <h3 className="mb-4">Todos os contratos</h3>

          {contracts.length === 0 ? (
            <p className="text-sm text-ink-faint">Nenhum contrato particular cadastrado ainda.</p>
          ) : (
            <table className="table w-full">
              <thead>
                <tr>
                  <th>Paciente</th>
                  <th>Tipo</th>
                  <th>Mensalidade</th>
                  <th>Vencimento</th>
                  <th>Início</th>
                  <th>Status</th>
                  <th>Faturas do mês</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => {
                  const patient = Array.isArray(c.patients) ? c.patients[0] : c.patients;
                  const invoices = (invoicesByContract.get(c.id) ?? []).filter(
                    (inv) => inv.due_date >= monthStart && inv.due_date < nextMonthStart
                  );
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className="font-semibold">{patient?.full_name ?? "—"}</div>
                        <div className="text-xs text-ink-faint">CPF: {patient?.cpf || "não informado"}</div>
                        {c.status === "ativo" && responsavelPorContrato.get(c.id) && <CpfResponsavel responsavel={responsavelPorContrato.get(c.id)!} />}
                      </td>
                      <td className="text-xs font-medium">{PLAN_LABEL[c.plan_type] ?? c.plan_type}</td>
                      <td className="tabular-figure font-bold text-sm">{formatCurrency(Number(c.monthly_fee))}</td>
                      <td className="tabular-figure text-xs">Todo dia {c.payment_day}</td>
                      <td className="tabular-figure text-xs text-ink-faint">
                        <div>{c.start_date}</div>
                        {(() => {
                          if (c.plan_type !== "particular" || c.status !== "ativo") return null;
                          const sem = semesterInfo(c.start_date, c.end_date, today);
                          if (!sem) return null;
                          return (
                            <>
                              <div>{sem.predicted ? "Semestre previsto até" : "Semestre até"} {sem.end}</div>
                              {sem.state !== "vigente" && <span className={`tag-status ${sem.state === "vencido" ? "st-cancelada" : "st-agendada"}`}>{semesterLabel(sem)}</span>}
                            </>
                          );
                        })()}
                      </td>
                      <td>
                        <span className={`tag-status ${c.status === "ativo" ? "st-realizada" : "st-cancelada"}`}>
                          {c.status === "ativo" ? "Ativo" : c.status}
                        </span>
                      </td>
                      <td>
                        <div className="flex flex-col gap-1">
                          {c.plan_type === "particular" && (
                            <a href={`/api/arquivos/contrato/${c.id}`} target="_blank" rel="noreferrer" className="btn btn-secondary text-xs">
                              Emitir contrato
                            </a>
                          )}
                          {invoices.length === 0 && c.status === "ativo" && <GenerateInvoiceButton contractId={c.id} />}
                          {invoices.map((inv) => (
                            <div key={inv.id} className="flex items-center gap-2">
                              <span className={`tag-status ${INVOICE_STATUS_TAG[inv.status] ?? "st-agendada"}`}>
                                {inv.status === "pago" ? "Paga" : inv.status === "atrasado" ? "Atrasada" : inv.status === "pendente" ? "Pendente" : "Cancelada"}
                              </span>
                              <span className="text-xs">{formatCurrency(Number(inv.amount))}</span>
                              {inv.status !== "pago" && inv.status !== "cancelado" && <BoletoButton fatura={inv} />}
                              {inv.status !== "pago" && <MarkInvoicePaidButton invoiceId={inv.id} />}
                              {inv.status === "pago" && (inv.paid_method === "pix" || inv.paid_method === "cartao") && <EstornarButton invoiceId={inv.id} />}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </PageContainer>
    </main>
  );
}
