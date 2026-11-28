import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { findMetricDef, formatMetricValue } from "@/lib/metric-catalog";
import { getActiveRuleSets } from "@/lib/bonus-rules";
import { computeLiveMetric, computeMetricActual } from "@/lib/metric-compute";

type Supa = SupabaseClient<Database>;

// ── Utilidades de período ────────────────────────────────────────────────
// Mês corrente em UTC — mesma simplificação usada no resto do app (nenhuma
// tela existente normaliza mês/competência por CLINIC_TIMEZONE ainda).
export function currentMonthRange() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { startISO: start.toISOString(), endISO: end.toISOString(), competenceMonth: start.toISOString().slice(0, 10) };
}

export function hoursBetween(startsAt: string, endsAt: string) {
  return (new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 3_600_000;
}

// ── Bonificação por cargo (§10.1/10.2/10.4) ──────────────────────────────
// Cálculo ao vivo, aproximado: `targets`/`metric_snapshots` (§10.6) ainda
// não têm linha nenhuma nesta clínica (pg_cron de fechamento mensal é
// trabalho futuro), então em vez de ler uma view fechada, recomputamos as 3
// métricas mais representativas de cada cargo direto de `appointments`/
// `billing_items` para o mês corrente. Pesos e demais métricas de cada
// cargo (§10.1/10.2/10.4 completos) ficam para quando a view SQL existir.
export type BonusRow = {
  role: string;
  metricLabel: string;
  actualLabel: string;
  progressPct: number;
  status: "atingida" | "perto" | "abaixo" | "sem_dado";
  weightPct: number;
  isEliminatory: boolean;
};

// Rótulo de exibição por cargo (dashboard só mostra estes 3 — terapeuta tem
// vitrine própria em app/terapeuta) e peso/eliminatória padrão usados
// quando não há vigência ativa em bonus_rule_sets pro cargo (module 'plr')
// — igual ao que já estava cravado em plr-section-client.tsx antes da tela
// de configuração (app/gestor/bonificacao/config) existir.
const PLR_ROLE_LABEL: Record<string, string> = {
  recepcao: "Recepção",
  supervisor: "Coordenação clínica",
  faturamento: "Faturamento",
};
const PLR_DEFAULT_WEIGHT: Record<string, number> = {
  recepcao: 20,
  supervisor: 30,
  faturamento: 25,
};

function evalTarget(actual: number | null, target: number, direction: "max" | "min") {
  if (actual == null) return { status: "sem_dado" as const, progressPct: 0 };
  if (direction === "max") {
    const progressPct = Math.min(100, Math.round((target / Math.max(actual, 0.0001)) * 100));
    if (actual <= target) return { status: "atingida" as const, progressPct };
    if (actual <= target * 1.25) return { status: "perto" as const, progressPct };
    return { status: "abaixo" as const, progressPct };
  }
  const progressPct = Math.min(100, Math.round((actual / target) * 100));
  if (actual >= target) return { status: "atingida" as const, progressPct };
  if (actual >= target * 0.8) return { status: "perto" as const, progressPct };
  return { status: "abaixo" as const, progressPct };
}

export async function getBonusRows(supabase: Supa, clinicId: string): Promise<BonusRow[]> {
  const { startISO, endISO } = currentMonthRange();
  const { data: monthAppointments } = await supabase
    .from("appointments")
    .select("status, starts_at, ends_at, patients!inner(clinic_id)")
    .eq("patients.clinic_id", clinicId)
    .gte("starts_at", startISO)
    .lt("starts_at", endISO);
  const list = monthAppointments ?? [];
  const consideredStatuses = ["realizada", "falta_familia"];
  const denom = list.filter((a) => consideredStatuses.includes(a.status));

  const scheduledHours = denom.reduce((sum, a) => sum + hoursBetween(a.starts_at, a.ends_at), 0);
  const realizedHours = denom
    .filter((a) => a.status === "realizada")
    .reduce((sum, a) => sum + hoursBetween(a.starts_at, a.ends_at), 0);
  const occupancyRate = scheduledHours > 0 ? realizedHours / scheduledHours : null;

  let glosaRate: number | null = null;
  const { data: insurers } = await supabase.from("insurers").select("id").eq("clinic_id", clinicId);
  const insurerIds = (insurers ?? []).map((i) => i.id);
  if (insurerIds.length > 0) {
    const { data: periods } = await supabase.from("billing_periods").select("id").in("insurer_id", insurerIds);
    const periodIds = (periods ?? []).map((p) => p.id);
    if (periodIds.length > 0) {
      const { data: items } = await supabase.from("billing_items").select("amount, status").in("billing_period_id", periodIds);
      const total = (items ?? []).reduce((sum, i) => sum + Number(i.amount), 0);
      const glosado = (items ?? []).filter((i) => i.status === "glosado").reduce((sum, i) => sum + Number(i.amount), 0);
      glosaRate = total > 0 ? glosado / total : null;
    }
  }

  // Meta padrão da recepção desde 20260910071000_intake_complete_rate_metric.sql:
  // no_show_rate saiu do PLR (falta é comportamento da família e a clínica não
  // faz reposição — a recepção não tinha alavanca). O piso de 95% acompanha o
  // 100% do PRD §10.1 com folga de um caso perdido a cada 20 entradas.
  const intakeCompleteRate = await computeLiveMetric(supabase, clinicId, "intake_complete_rate", startISO, endISO);
  const intakeComplete = evalTarget(intakeCompleteRate, 0.95, "min");
  const occupancy = evalTarget(occupancyRate, 0.85, "min");
  const glosa = evalTarget(glosaRate, 0.04, "max");

  const defaultRows: Record<string, BonusRow> = {
    recepcao: {
      role: "Recepção",
      metricLabel: "Cadastro completo antes da 1ª sessão ≥ 95%",
      actualLabel: intakeCompleteRate != null ? `${(intakeCompleteRate * 100).toFixed(1)}%` : "sem 1ª sessão no mês",
      weightPct: PLR_DEFAULT_WEIGHT.recepcao,
      isEliminatory: false,
      ...intakeComplete,
    },
    supervisor: {
      role: "Coordenação clínica",
      metricLabel: "Aproveitamento da agenda (horas realizadas ÷ agendadas) ≥ 85%",
      actualLabel: occupancyRate != null ? `${(occupancyRate * 100).toFixed(1)}%` : "sem sessões no mês",
      weightPct: PLR_DEFAULT_WEIGHT.supervisor,
      isEliminatory: false,
      ...occupancy,
    },
    faturamento: {
      role: "Faturamento",
      metricLabel: "Glosa ≤ 4% do faturado",
      actualLabel: glosaRate != null ? `${(glosaRate * 100).toFixed(1)}%` : "sem competência aberta",
      weightPct: PLR_DEFAULT_WEIGHT.faturamento,
      isEliminatory: true,
      ...glosa,
    },
  };

  // Vigência ativa (module 'plr') por cargo, cadastrada em
  // app/gestor/bonificacao/config: substitui a linha padrão acima por uma
  // linha por métrica configurada, com peso/meta reais. Sem vigência ativa
  // pro cargo, mantém o cálculo padrão de sempre (nenhuma mudança visível
  // até o gestor configurar).
  const activeRuleSets = await getActiveRuleSets(supabase, clinicId);
  const plrByRole = new Map(activeRuleSets.filter((s) => s.module === "plr").map((s) => [s.role, s]));

  const rows: BonusRow[] = [];
  for (const role of Object.keys(PLR_ROLE_LABEL)) {
    const ruleSet = plrByRole.get(role);
    if (!ruleSet || ruleSet.items.length === 0) {
      rows.push(defaultRows[role]);
      continue;
    }

    for (const item of ruleSet.items) {
      const def = findMetricDef(role, item.metricKey);
      const direction = def?.direction ?? "min";
      const unit = def?.unit ?? "pct";
      const label = def?.label ?? item.metricKey;
      const { actual } = await computeMetricActual(supabase, clinicId, role, item.metricKey, startISO, endISO);
      const targetFraction = unit === "pct" ? item.targetValue / 100 : item.targetValue;
      rows.push({
        role: PLR_ROLE_LABEL[role],
        metricLabel: label,
        actualLabel: actual != null ? formatMetricValue(actual, unit) : "sem dado no período",
        weightPct: item.weightPct,
        isEliminatory: item.eliminatory,
        ...evalTarget(actual, targetFraction, direction),
      });
    }
  }

  return rows;
}

// ── Histórico mensal fechado (§10.6, close_monthly_metric_snapshots) ────
// Só tem linha a partir do mês em que o job (migration 20260904000027)
// rodar pela primeira vez no dia 1 — meses antes disso ficam sem histórico
// mesmo, não tem como reconstruir retroativamente sem os dados originais.
const CLOSED_METRIC_LABEL: Record<string, string> = {
  // Continua fechando todo mês como monitor de operação da clínica — deixou
  // de ser meta de PLR da recepção (20260910071000_intake_complete_rate_metric.sql).
  no_show_rate: "No-show (clínica)",
  intake_complete_rate: "Cadastro completo antes da 1ª sessão (recepção)",
  occupancy_rate: "Aproveitamento da agenda (coordenação)",
  glosa_rate: "Glosa (faturamento)",
  no_auth_sessions: "Sessões sem guia vigente",
  confirm_d1_rate: "Confirmação D-1 (recepção)",
  clinic_cancel_rate: "Cancelamento pela clínica/terapeuta",
  churn_rate: "Evasão (coordenação)",
  queue_days: "Dias até 1ª sessão",
  first_response_min: "Tempo de primeira resposta",
  interessado_to_eval_rate: "Interessado → avaliação agendada",
  eval_show_rate: "Avaliação realizada / agendada",
  glosa_recovery: "Recuperação de glosa",
  batch_lead_days: "Dias até exportar lote",
  dso_days: "Dias até o pagamento (DSO)",
};

const CLOSED_METRIC_UNIT: Record<string, "pct" | "dias" | "min" | "score"> = {
  queue_days: "dias",
  first_response_min: "min",
  batch_lead_days: "dias",
  dso_days: "dias",
};

export type ClosedMetricRow = {
  periodLabel: string;
  metricKey: string;
  metricLabel: string;
  valueLabel: string;
};

export async function getClosedMetricHistory(supabase: Supa, clinicId: string, months = 6): Promise<ClosedMetricRow[]> {
  const { data } = await supabase
    .from("metric_snapshots")
    .select("metric_key, period_start, value")
    .eq("scope_type", "clinica")
    .eq("scope_id", clinicId)
    .in("metric_key", Object.keys(CLOSED_METRIC_LABEL))
    .order("period_start", { ascending: false })
    .limit(months * Object.keys(CLOSED_METRIC_LABEL).length);

  return (data ?? []).map((r) => {
    const [year, month] = r.period_start.split("-");
    const unit = CLOSED_METRIC_UNIT[r.metric_key] ?? "pct";
    return {
      periodLabel: `${month}/${year}`,
      metricKey: r.metric_key,
      metricLabel: CLOSED_METRIC_LABEL[r.metric_key] ?? r.metric_key,
      valueLabel: formatMetricValue(Number(r.value), unit),
    };
  });
}

// ── Terapeutas · progressão de faixa (§10.3) ─────────────────────────────
export type TierRow = {
  id: string;
  name: string;
  tier: string;
  hasContract: boolean;
  currentModulePrice: number | null;
  sessions: number;
  note24hRateLabel: string;
  hasSessions: boolean;
  nextTierLabel: string;
  eligible: boolean;
};

export async function getTierProgression(supabase: Supa, clinicId: string): Promise<TierRow[]> {
  const { data: therapists } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", clinicId)
    .eq("role", "terapeuta")
    .eq("hidden_in_app", false)
    .eq("active", true)
    .order("full_name");
  const list = therapists ?? [];
  if (list.length === 0) return [];
  const ids = list.map((t) => t.id);

  const { data: contracts } = await supabase
    .from("therapist_contracts")
    .select("profile_id, tier, module_price, valid_from, valid_to")
    .in("profile_id", ids);
  const now = Date.now();
  const tierByTherapist = new Map<string, string>();
  const rateByTherapist = new Map<string, number>();
  for (const c of contracts ?? []) {
    const from = new Date(c.valid_from).getTime();
    const to = c.valid_to ? new Date(c.valid_to).getTime() : null;
    // Só entram contratos por Módulo Assistencial (module_price) — contratos
    // legados por hora (module_price null) não propõem mais progressão aqui.
    if (from <= now && (to == null || to >= now) && c.module_price != null) {
      tierByTherapist.set(c.profile_id, c.tier);
      rateByTherapist.set(c.profile_id, Number(c.module_price));
    }
  }

  const ninetyDaysAgoISO = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data: sessions } = await supabase
    .from("appointments")
    .select("id, therapist_id, patient_id, status, starts_at, ends_at")
    .in("therapist_id", ids)
    .gte("starts_at", ninetyDaysAgoISO);
  const sessionList = sessions ?? [];

  const realizedIds = sessionList.filter((s) => s.status === "realizada").map((s) => s.id);
  const noteByAppointment = new Map<string, string>();
  if (realizedIds.length > 0) {
    const { data: notes } = await supabase
      .from("session_notes")
      .select("appointment_id, created_at_server")
      .in("appointment_id", realizedIds);
    for (const n of notes ?? []) {
      const existing = noteByAppointment.get(n.appointment_id);
      if (!existing || new Date(n.created_at_server) < new Date(existing)) {
        noteByAppointment.set(n.appointment_id, n.created_at_server);
      }
    }
  }

  return list.map((t) => {
    const mine = sessionList.filter((s) => s.therapist_id === t.id);
    const realized = mine.filter((s) => s.status === "realizada");

    let onTime = 0;
    for (const s of realized) {
      const noteAt = noteByAppointment.get(s.id);
      if (noteAt && new Date(noteAt).getTime() <= new Date(s.ends_at).getTime() + 24 * 60 * 60 * 1000) onTime += 1;
    }
    const note24hRate = realized.length > 0 ? onTime / realized.length : null;

    const eligible = note24hRate != null && note24hRate >= 0.98 && realized.length >= 10;

    const hasContract = tierByTherapist.has(t.id);
    const hasSessions = note24hRate != null;

    return {
      id: t.id,
      name: t.full_name,
      tier: hasContract ? (tierByTherapist.get(t.id) as string) : "Sem contrato",
      hasContract,
      currentModulePrice: rateByTherapist.get(t.id) ?? null,
      sessions: realized.length,
      note24hRateLabel: hasSessions ? `${Math.round((note24hRate as number) * 100)}%` : "",
      hasSessions,
      nextTierLabel: eligible ? "Elegível — proposta ao gestor" : "Mantém faixa atual",
      eligible,
    };
  });
}
