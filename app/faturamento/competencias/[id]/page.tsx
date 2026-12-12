import { PageHeader } from "@/components/page-header";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { computeCompetenceEligibility } from "@/lib/billing-eligibility";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { PageContainer } from "@/components/page-container";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";
import { previousMonthStartOf } from "@/lib/period";
import { ReprocessButton } from "./reprocess-button";
import { CsvExportButton } from "../csv-export-button";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  aberta: "Aberta",
  fechada: "Fechada",
  enviada: "Exportada",
  paga: "Paga",
};

const STATUS_TAG_CLASS: Record<string, string> = {
  aberta: "st-agendada",
  fechada: "st-em-atendimento",
  enviada: "st-confirmada",
  paga: "st-realizada",
};

function formatMonthLabel(monthStr: string): string {
  const [year, month] = monthStr.split("-");
  return `${month}/${year}`;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: CLINIC_TIMEZONE,
  });
}

function formatCurrency(amount: number): string {
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default async function CompetenceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: period } = await supabase
    .from("billing_periods")
    .select("id, competence_month, status, insurer_id, exported_at, insurers(name)")
    .eq("id", id)
    .maybeSingle();

  if (!period) {
    notFound();
  }

  const insurerName = (period.insurers as { name: string } | null)?.name ?? "Plano de Saúde";
  const monthStr = period.competence_month.slice(0, 7);

  // Itens, competência anterior do mesmo plano (base do comparativo) e elegibilidade
  // não dependem entre si: saem juntos.
  const [{ data: rawItems }, { data: previousPeriod }, { inconsistent }] = await Promise.all([
    supabase
      .from("billing_items")
      .select(
        "id, procedure_code, amount, quantity, appointments(starts_at, patients(full_name), therapist:profiles!therapist_id(full_name))",
      )
      .eq("billing_period_id", id)
      .order("id"),
    supabase
      .from("billing_periods")
      .select("id, billing_items(amount)")
      .eq("insurer_id", period.insurer_id)
      .eq("competence_month", previousMonthStartOf(monthStr))
      .maybeSingle(),
    computeCompetenceEligibility(supabase, period.insurer_id, monthStr),
  ]);

  const items = (rawItems ?? []).map((item) => {
    const appt = item.appointments as {
      starts_at: string;
      patients: { full_name: string } | null;
      therapist: { full_name: string } | null;
    } | null;

    return {
      id: item.id,
      procedureCode: item.procedure_code,
      // > 1 só no Treino ABA: o bloco de 2h cobra as 3 sessões que consumiu,
      // rateadas entre as guias ABA. `amount` já é o total da linha.
      quantity: item.quantity,
      amount: Number(item.amount),
      startsAt: appt?.starts_at ?? null,
      patientName: appt?.patients?.full_name ?? "Paciente",
      therapistName: appt?.therapist?.full_name ?? "Terapeuta",
    };
  });

  const total = items.reduce((sum, item) => sum + item.amount, 0);

  const previousTotal = previousPeriod
    ? (previousPeriod.billing_items ?? []).reduce((sum, item) => sum + Number(item.amount), 0)
    : null;

  return (
    <>
      <PageContainer>
        <PageHeader
          title={insurerName}
          context={`Competência · ${formatMonthLabel(monthStr)}${period.exported_at ? ` · exportado em ${formatDateTime(period.exported_at)}` : ""}`}
          actions={
            <>
              <span className={`tag-status inline-flex ${STATUS_TAG_CLASS[period.status] ?? "st-cancelada"}`}>
                {STATUS_LABEL[period.status] ?? period.status}
              </span>
              <ReprocessButton insurerId={period.insurer_id} monthStr={monthStr} />
              <CsvExportButton billingPeriodId={period.id} />
            </>
          }
        />

        <KpiCard
          className="w-fit min-w-[260px]"
          label="Total da competência"
          value={formatCurrency(total)}
          size="lg"
          comparison={computeVariation(total, previousTotal, { reference: "competência anterior" })}
        />

        <section>
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
            Itens faturáveis ({items.length})
          </h6>
          <table className="table">
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Data</th>
                <th>Procedimento</th>
                <th>Terapeuta</th>
                <th>Prontuário</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="font-semibold">{item.patientName}</td>
                  <td className="tabular-figure">{item.startsAt ? formatDateTime(item.startsAt) : "—"}</td>
                  <td>
                    {item.procedureCode}
                    {item.quantity > 1 && <span className="text-xs text-ink-faint"> · {item.quantity} sessões</span>}
                  </td>
                  <td className="text-ink-faint">{item.therapistName}</td>
                  <td>
                    <span className="rounded bg-status-positive-soft px-2 py-0.5 text-xs font-medium text-status-positive-text border border-status-positive">
                      Evolução Assinada
                    </span>
                  </td>
                  <td className="tabular-figure font-semibold">{formatCurrency(item.amount)}</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-ink-faint">
                    Nenhum item faturável ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section>
          <h6 style={{ color: "var(--status-falta)" }} className="mb-3">
            Inconsistências ({inconsistent.length})
          </h6>
          <table className="table">
            <thead>
              <tr>
                <th>Paciente</th>
                <th>Data</th>
                <th>Motivo</th>
              </tr>
            </thead>
            <tbody>
              {inconsistent.map((session) => (
                <tr key={session.appointmentId}>
                  <td className="font-semibold">{session.patientName}</td>
                  <td className="tabular-figure">{formatDateTime(session.startsAt)}</td>
                  <td style={{ color: "var(--status-falta)" }}>{session.reason}</td>
                </tr>
              ))}
              {inconsistent.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-ink-faint">
                    Nenhuma inconsistência nesta competência.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </PageContainer>
    </>
  );
}
