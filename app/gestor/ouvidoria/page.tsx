import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { AuditoriaSubnav } from "@/components/auditoria-subnav";
import { AlertTriangle, MessageSquareWarning, ShieldAlert } from "lucide-react";
import { NewIncidentDialog } from "./new-incident-dialog";
import { IncidentStatusForm } from "./incident-status-form";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { KpiComparisonLine } from "@/components/kpi-card";
import { currentMonthRange } from "@/app/gestor/data";
import { computeVariation } from "@/lib/kpi-variation";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = {
  reclamacao: "Reclamação",
  evento_adverso: "Evento Adverso",
  nao_conformidade: "Não Conformidade",
};

const SEVERITY_TAG: Record<string, string> = {
  baixa: "st-agendada",
  media: "st-agendada",
  alta: "st-falta",
  critica: "st-falta",
};

const SEVERITY_LABEL: Record<string, string> = {
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
  critica: "Crítica",
};

const STATUS_LABEL: Record<string, string> = {
  aberto: "Aberto",
  em_analise: "Em Análise",
  plano_de_acao: "Plano de Ação",
  resolvido: "Resolvido",
  arquivado: "Arquivado",
};

const STATUS_TAG: Record<string, string> = {
  aberto: "st-falta",
  em_analise: "st-agendada",
  plano_de_acao: "st-agendada",
  resolvido: "st-realizada",
  arquivado: "st-cancelada",
};

export default async function OuvidoriaPage() {
  const supabase = await createClient();

  const [{ data: incidentRows }, { data: patientRows }] = await Promise.all([
    supabase
      .from("incident_reports")
      .select("id, kind, severity, description, occurred_at, created_at, resolved_at, status, action_plan, patients(full_name), profiles!reported_by(full_name)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("occurred_at", { ascending: false }),
    supabase.from("patients").select("id, full_name").eq("clinic_id", DEV_CLINIC_ID).order("full_name"),
  ]);

  const incidents = incidentRows ?? [];
  const open = incidents.filter((i) => i.status === "aberto" || i.status === "em_analise" || i.status === "plano_de_acao");
  const critical = incidents.filter((i) => i.severity === "critica" && i.status !== "resolvido" && i.status !== "arquivado");
  const adverseEvents = incidents.filter((i) => i.kind === "evento_adverso");

  // Comparativo (regra 1): o mesmo número no dia 1 do mês. "Em aberto" naquela data = já
  // registrado e ainda sem resolução (resolved_at) ou resolvido só depois dela. Registro
  // arquivado sem data de resolução não entra na base, pois não dá para saber quando saiu.
  const { startISO: monthStartISO } = currentMonthRange();
  const OPEN = new Set(["aberto", "em_analise", "plano_de_acao"]);
  const wasOpenAtMonthStart = (i: (typeof incidents)[number]) =>
    i.created_at < monthStartISO && (i.resolved_at ? i.resolved_at >= monthStartISO : OPEN.has(i.status));
  const openAtStart = incidents.filter(wasOpenAtMonthStart);
  const criticalAtStart = openAtStart.filter((i) => i.severity === "critica");
  const adverseAtStart = adverseEvents.filter((i) => i.created_at < monthStartISO);
  const fromStart = { reference: "início do mês", higherIsBetter: false } as const;

  return (
    <main className="flex flex-1 flex-col pb-8" style={{ background: "var(--color-bg)" }}>
      <AuditoriaSubnav activeTab="ouvidoria" />

      <PageHeader
        hideTitle
        title="Ouvidoria, Incidentes e Não Conformidades"
        actions={<NewIncidentDialog patients={patientRows ?? []} />}
      />
      <PageContainer>

        <section className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          <div className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-faint mb-2">
              <MessageSquareWarning size={18} className="text-status-pending-text" /> Registros Abertos
            </div>
            <div className="tabular-figure text-3xl font-bold" style={{ fontFamily: "var(--font-heading)" }}>
              {open.length}
            </div>
            <span className="text-xs text-ink-faint mt-1 block">Aberto, em análise ou com plano de ação</span>
            <KpiComparisonLine className="mt-2" comparison={computeVariation(open.length, openAtStart.length, fromStart)} />
          </div>

          <div className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-faint mb-2">
              <ShieldAlert size={18} className="text-status-negative-text" /> Gravidade Crítica em Aberto
            </div>
            <div
              className="tabular-figure text-3xl font-bold"
              style={{ fontFamily: "var(--font-heading)", color: critical.length > 0 ? "var(--status-falta)" : "var(--status-realizada)" }}
            >
              {critical.length}
            </div>
            <span className="text-xs text-ink-faint mt-1 block">Priorizar tratamento imediato</span>
            <KpiComparisonLine className="mt-2" comparison={computeVariation(critical.length, criticalAtStart.length, fromStart)} />
          </div>

          <div className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-faint mb-2">
              <AlertTriangle size={18} className="text-teal-800" /> Eventos Adversos (total)
            </div>
            <div className="tabular-figure text-3xl font-bold" style={{ fontFamily: "var(--font-heading)" }}>
              {adverseEvents.length}
            </div>
            <span className="text-xs text-ink-faint mt-1 block">Quedas, crises comportamentais, acidentes</span>
            <KpiComparisonLine className="mt-2" comparison={computeVariation(adverseEvents.length, adverseAtStart.length, fromStart)} />
          </div>
        </section>

        <section className="rounded-xl border p-6 shadow-sm" style={{ background: "#fff", borderColor: "var(--color-neutral-200)" }}>
          <h3 className="mb-4">Todos os Registros</h3>

          {incidents.length === 0 ? (
            <p className="text-sm text-ink-faint">Nenhum registro ainda. Toque em “Novo Registro”, no alto da tela, para lançar o primeiro.</p>
          ) : (
            <table className="table w-full">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Gravidade</th>
                  <th>Paciente</th>
                  <th>Descrição</th>
                  <th>Reportado por</th>
                  <th>Ocorrido em</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((i) => (
                  <tr key={i.id}>
                    <td className="text-xs font-semibold">{KIND_LABEL[i.kind] ?? i.kind}</td>
                    <td>
                      <span className={`tag-status ${SEVERITY_TAG[i.severity] ?? "st-agendada"}`}>{SEVERITY_LABEL[i.severity] ?? i.severity}</span>
                    </td>
                    <td className="text-xs">{(i.patients as any)?.full_name ?? "—"}</td>
                    <td className="max-w-xs truncate text-xs text-ink-soft" title={i.description}>
                      {i.description}
                    </td>
                    <td className="text-xs text-ink-faint">{(i.profiles as any)?.full_name ?? "—"}</td>
                    <td className="tabular-figure text-xs text-ink-faint">
                      {new Date(i.occurred_at).toLocaleString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                    </td>
                    <td>
                      <span className={`tag-status ${STATUS_TAG[i.status] ?? "st-agendada"}`}>{STATUS_LABEL[i.status] ?? i.status}</span>
                    </td>
                    <td>
                      <IncidentStatusForm incidentId={i.id} status={i.status} actionPlan={i.action_plan} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </PageContainer>
    </main>
  );
}
