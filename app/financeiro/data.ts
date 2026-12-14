import { currentMonthRange } from "@/app/gestor/data";
import type { Supa } from "@/lib/supa";
import { previousMonthStartOf } from "@/lib/period";

export type RepasseRow = {
  id: string;
  name: string;
  tier: string;
  /** Nº de Módulos Assistenciais entregues (cláusula 6ª) — não é mais nº de sessões/horas. */
  modulesDeliveredCount: number;
  grossAmount: number;
  /** Indenização por módulos esvaziados por falta com aviso <24h (cláusula 6.7) — discriminada, nunca somada dentro de grossAmount. */
  indemnityAmount: number;
  repasseAmount: number;
  statusLabel: "A pagar" | "Pago" | "Sem módulos";
  isLive: boolean;
  /** Id da linha em `payouts` já fechada — null quando `isLive` (nada pra marcar como pago ainda). */
  payoutId: string | null;
};

/** Fechamento do mês anterior (tabela `payouts`), base do comparativo dos totais de repasse. */
export type RepasseBaseline = { totalGross: number; totalNetPayout: number; totalModules: number; therapists: number };

/**
 * Linhas de repasse do mês corrente, por Módulo Assistencial entregue
 * (cláusula 6ª do contrato-quadro PJ–PJ) — não é mais hora × valor-hora por
 * sessão. Quando existe uma linha em `payouts` pra (terapeuta, competência)
 * usamos ela (fechada/aprovada/paga); quando não existe, calculamos ao
 * vivo via `compute_assistance_modules` (mesma função usada pelo
 * fechamento mensal, `close_monthly_payouts_for_month`) × `module_price`
 * do contrato vigente do terapeuta.
 */
export async function getRepasseRows(
  supabase: Supa,
  clinicId: string,
): Promise<{ rows: RepasseRow[]; totalGross: number; totalOpenPayout: number; previous: RepasseBaseline }> {
  const { startISO, endISO, competenceMonth } = currentMonthRange();

  const { data: therapists } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", clinicId)
    .eq("role", "terapeuta")
    .eq("hidden_in_app", false)
    .eq("active", true)
    .order("full_name");
  const list = therapists ?? [];
  if (list.length === 0) {
    return { rows: [], totalGross: 0, totalOpenPayout: 0, previous: { totalGross: 0, totalNetPayout: 0, totalModules: 0, therapists: 0 } };
  }
  const ids = list.map((t) => t.id);

  const previousCompetence = previousMonthStartOf(competenceMonth);
  const [{ data: contracts }, { data: modules }, { data: existingPayouts }, { data: previousPayouts }] = await Promise.all([
    supabase
      .from("therapist_contracts")
      .select("profile_id, tier, module_price, noshow_compensation_pct, valid_from, valid_to")
      .in("profile_id", ids),
    supabase.rpc("compute_assistance_modules", {
      p_therapist_ids: ids,
      p_period_start: startISO,
      p_period_end: endISO,
    }),
    supabase
      .from("payouts")
      .select("id, therapist_id, gross_amount, indemnity_amount, adjustments, status, modules_delivered_count")
      .in("therapist_id", ids)
      .eq("competence_month", competenceMonth),
    supabase
      .from("payouts")
      .select("gross_amount, indemnity_amount, adjustments, modules_delivered_count")
      .in("therapist_id", ids)
      .eq("competence_month", previousCompetence),
  ]);

  const now = Date.now();
  const currentContract = new Map<string, { tier: string; modulePrice: number; noshowPct: number }>();
  for (const c of contracts ?? []) {
    const from = new Date(c.valid_from).getTime();
    const to = c.valid_to ? new Date(c.valid_to).getTime() : null;
    if (from <= now && (to == null || to >= now) && c.module_price != null) {
      currentContract.set(c.profile_id, {
        tier: c.tier,
        modulePrice: Number(c.module_price),
        noshowPct: Number(c.noshow_compensation_pct),
      });
    }
  }

  const modulesByTherapist = new Map<string, { delivered: number; emptied: number }>();
  for (const m of modules ?? []) {
    const acc = modulesByTherapist.get(m.therapist_id) ?? { delivered: 0, emptied: 0 };
    if (m.delivered) acc.delivered += 1;
    if (m.emptied_by_noshow) acc.emptied += 1;
    modulesByTherapist.set(m.therapist_id, acc);
  }

  const payoutByTherapist = new Map((existingPayouts ?? []).map((p) => [p.therapist_id, p]));

  let totalGross = 0;
  let totalOpenPayout = 0;
  const rows: RepasseRow[] = list.map((t) => {
    const contract = currentContract.get(t.id);
    const myModules = modulesByTherapist.get(t.id) ?? { delivered: 0, emptied: 0 };
    const existing = payoutByTherapist.get(t.id);

    let modulesDeliveredCount: number;
    let grossAmount: number;
    let indemnityAmount: number;
    let repasseAmount: number;
    let statusLabel: RepasseRow["statusLabel"];
    let isLive: boolean;
    let payoutId: string | null;

    if (existing) {
      modulesDeliveredCount = existing.modules_delivered_count;
      grossAmount = Number(existing.gross_amount);
      indemnityAmount = Number(existing.indemnity_amount ?? 0);
      repasseAmount = grossAmount + indemnityAmount + Number(existing.adjustments ?? 0);
      statusLabel = modulesDeliveredCount === 0 && indemnityAmount === 0 ? "Sem módulos" : existing.status === "pago" ? "Pago" : "A pagar";
      isLive = false;
      payoutId = existing.id;
    } else {
      modulesDeliveredCount = myModules.delivered;
      grossAmount = contract ? myModules.delivered * contract.modulePrice : 0;
      indemnityAmount = contract ? myModules.emptied * contract.modulePrice * (contract.noshowPct / 100) : 0;
      repasseAmount = grossAmount + indemnityAmount;
      statusLabel = modulesDeliveredCount === 0 && indemnityAmount === 0 ? "Sem módulos" : "A pagar";
      isLive = true;
      payoutId = null;
    }

    totalGross += grossAmount;
    if (statusLabel === "A pagar") totalOpenPayout += repasseAmount;

    return {
      id: t.id,
      name: t.full_name,
      tier: contract?.tier ?? "—",
      modulesDeliveredCount,
      grossAmount,
      indemnityAmount,
      repasseAmount,
      statusLabel,
      isLive,
      payoutId,
    };
  });

  const previous: RepasseBaseline = { totalGross: 0, totalNetPayout: 0, totalModules: 0, therapists: 0 };
  for (const p of previousPayouts ?? []) {
    const gross = Number(p.gross_amount);
    previous.totalGross += gross;
    previous.totalNetPayout += gross + Number(p.indemnity_amount ?? 0) + Number(p.adjustments ?? 0);
    previous.totalModules += p.modules_delivered_count;
    previous.therapists += 1;
  }

  return { rows, totalGross, totalOpenPayout, previous };
}

export type GlosaRow = {
  id: string;
  insurerName: string;
  guideNumber: string;
  procedureCode: string;
  reason: string;
  amount: number;
  statusLabel: string;
  tagClass: string;
};

const BILLING_STATUS_LABEL: Record<string, { label: string; tagClass: string }> = {
  glosado: { label: "Glosada", tagClass: "st-falta" },
  recursado: { label: "Em recurso", tagClass: "st-em-atendimento" },
  recuperado: { label: "Recuperada", tagClass: "st-confirmada" },
};

export async function getGlosaRows(supabase: Supa, clinicId: string): Promise<GlosaRow[]> {
  const { data: insurers } = await supabase.from("insurers").select("id, name").eq("clinic_id", clinicId);
  const insurerIds = (insurers ?? []).map((i) => i.id);
  if (insurerIds.length === 0) return [];
  const insurerNameById = new Map((insurers ?? []).map((i) => [i.id, i.name]));

  const { data: periods } = await supabase.from("billing_periods").select("id, insurer_id").in("insurer_id", insurerIds);
  const periodIds = (periods ?? []).map((p) => p.id);
  const insurerByPeriod = new Map((periods ?? []).map((p) => [p.id, p.insurer_id]));
  if (periodIds.length === 0) return [];

  const { data: items } = await supabase
    .from("billing_items")
    .select("id, billing_period_id, procedure_code, status, appointment_id")
    .in("billing_period_id", periodIds)
    .in("status", ["glosado", "recursado", "recuperado"]);
  const itemList = items ?? [];
  if (itemList.length === 0) return [];
  const itemById = new Map(itemList.map((i) => [i.id, i]));

  const appointmentIds = [...new Set(itemList.map((i) => i.appointment_id))];
  const { data: appointments } = await supabase.from("appointments").select("id, authorization_id").in("id", appointmentIds);
  const authByAppointment = new Map((appointments ?? []).map((a) => [a.id, a.authorization_id]));
  const authIds = [...new Set((appointments ?? []).map((a) => a.authorization_id).filter((id): id is string => id != null))];
  const { data: authorizations } = authIds.length
    ? await supabase.from("authorizations").select("id, guide_number").in("id", authIds)
    : { data: [] as { id: string; guide_number: string | null }[] };
  const guideByAuth = new Map((authorizations ?? []).map((a) => [a.id, a.guide_number]));

  const { data: glosas } = await supabase
    .from("glosas")
    .select("id, billing_item_id, reason_code, reason_text, amount")
    .in(
      "billing_item_id",
      itemList.map((i) => i.id),
    );

  return (glosas ?? []).map((g) => {
    const item = itemById.get(g.billing_item_id);
    const insurerId = item ? insurerByPeriod.get(item.billing_period_id) : undefined;
    const authId = item ? authByAppointment.get(item.appointment_id) : undefined;
    const style = BILLING_STATUS_LABEL[item?.status ?? "glosado"] ?? BILLING_STATUS_LABEL.glosado!;
    return {
      id: g.id,
      insurerName: insurerId ? (insurerNameById.get(insurerId) ?? "—") : "—",
      guideNumber: (authId && guideByAuth.get(authId)) || "sem nº de guia",
      procedureCode: item?.procedure_code ?? "—",
      reason: g.reason_text ?? g.reason_code,
      amount: Number(g.amount),
      statusLabel: style.label,
      tagClass: style.tagClass,
    };
  });
}

export type FinanceiroKpis = {
  receitaBruta: number;
  repassesAPagar: number;
  glosasEmAberto: number;
  dsoMedioDias: number | null;
  /**
   * Base do mês anterior para o comparativo (regra 1). `receitaBruta`: faturado das sessões do mês
   * anterior. `dsoMedioDias`: prazo médio medido só com o que já estava pago antes do mês atual.
   * Repasses a pagar e glosas em aberto são saldo de hoje e não guardam histórico
   * (glosas/payouts sem data de abertura), então não têm base.
   */
  previous: { receitaBruta: number; dsoMedioDias: number | null };
};

function monthWindow(startISO: string, monthsBack: number) {
  const base = new Date(startISO);
  return {
    startISO: new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - monthsBack, 1)).toISOString(),
    endISO: new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - monthsBack + 1, 1)).toISOString(),
  };
}

function averageDays(samples: number[]): number | null {
  return samples.length > 0 ? Math.round(samples.reduce((s, d) => s + d, 0) / samples.length) : null;
}

export async function getFinanceiroKpis(
  supabase: Supa,
  clinicId: string,
  repassesAPagar: number,
  glosaRows: GlosaRow[],
): Promise<FinanceiroKpis> {
  const { startISO, endISO } = currentMonthRange();
  const prev = monthWindow(startISO, 1);
  const { data: insurers } = await supabase.from("insurers").select("id").eq("clinic_id", clinicId);
  const insurerIds = (insurers ?? []).map((i) => i.id);

  let receitaBruta = 0;
  let receitaBrutaPrev = 0;
  let dsoMedioDias: number | null = null;
  let dsoMedioDiasPrev: number | null = null;
  if (insurerIds.length > 0) {
    const { data: periods } = await supabase.from("billing_periods").select("id, exported_at").in("insurer_id", insurerIds);
    const periodIds = (periods ?? []).map((p) => p.id);
    const exportedAtByPeriod = new Map((periods ?? []).map((p) => [p.id, p.exported_at]));
    if (periodIds.length > 0) {
      // Sessões do mês e do mês anterior numa só consulta (sem cascata): o mês de cada
      // sessão decide em qual receita o item entra.
      const [{ data: sessions }, { data: items }] = await Promise.all([
        supabase
          .from("appointments")
          .select("id, starts_at, patients!inner(clinic_id)")
          .eq("patients.clinic_id", clinicId)
          .gte("starts_at", prev.startISO)
          .lt("starts_at", endISO),
        supabase.from("billing_items").select("amount, appointment_id, paid_at, billing_period_id").in("billing_period_id", periodIds),
      ]);
      const monthApptIds = new Set<string>();
      const prevMonthApptIds = new Set<string>();
      for (const a of sessions ?? []) {
        if (a.starts_at >= startISO) monthApptIds.add(a.id);
        else prevMonthApptIds.add(a.id);
      }
      const dsoSamples: number[] = [];
      const dsoSamplesPrev: number[] = [];
      for (const item of items ?? []) {
        if (monthApptIds.has(item.appointment_id)) receitaBruta += Number(item.amount);
        else if (prevMonthApptIds.has(item.appointment_id)) receitaBrutaPrev += Number(item.amount);
        const exportedAt = exportedAtByPeriod.get(item.billing_period_id);
        if (item.paid_at && exportedAt) {
          const days = (new Date(item.paid_at).getTime() - new Date(exportedAt).getTime()) / (24 * 60 * 60 * 1000);
          if (days >= 0) {
            dsoSamples.push(days);
            if (item.paid_at < startISO) dsoSamplesPrev.push(days);
          }
        }
      }
      dsoMedioDias = averageDays(dsoSamples);
      dsoMedioDiasPrev = averageDays(dsoSamplesPrev);
    }
  }

  const glosasEmAberto = glosaRows.filter((g) => g.statusLabel !== "Recuperada").reduce((sum, g) => sum + g.amount, 0);

  return {
    receitaBruta,
    repassesAPagar,
    glosasEmAberto,
    dsoMedioDias,
    previous: { receitaBruta: receitaBrutaPrev, dsoMedioDias: dsoMedioDiasPrev },
  };
}

export type MonthRevenueBar = { label: string; ok: number; glosa: number };

export async function getRevenueByMonth(supabase: Supa, clinicId: string): Promise<MonthRevenueBar[]> {
  const { data: insurers } = await supabase.from("insurers").select("id").eq("clinic_id", clinicId);
  const insurerIds = (insurers ?? []).map((i) => i.id);
  if (insurerIds.length === 0) return [];

  const now = new Date();
  const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);

  const { data: periods } = await supabase
    .from("billing_periods")
    .select("id, competence_month")
    .in("insurer_id", insurerIds)
    .gte("competence_month", sixMonthsAgo);
  const periodList = periods ?? [];
  if (periodList.length === 0) return [];
  const monthByPeriod = new Map(periodList.map((p) => [p.id, p.competence_month.slice(0, 7)]));

  const { data: items } = await supabase.from("billing_items").select("amount, status, billing_period_id").in(
    "billing_period_id",
    periodList.map((p) => p.id),
  );

  const buckets = new Map<string, { ok: number; glosa: number }>();
  for (let i = 5; i >= 0; i--) {
    const key = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    buckets.set(key, { ok: 0, glosa: 0 });
  }
  for (const item of items ?? []) {
    const month = monthByPeriod.get(item.billing_period_id);
    const bucket = month ? buckets.get(month) : undefined;
    if (!bucket) continue;
    if (item.status === "glosado") bucket.glosa += Number(item.amount);
    else bucket.ok += Number(item.amount);
  }

  return [...buckets.entries()].map(([key, v]) => {
    const [year, month] = key.split("-");
    const label = new Date(Date.UTC(Number(year), Number(month) - 1, 1)).toLocaleDateString("pt-BR", { month: "short" });
    return { label, ok: v.ok, glosa: v.glosa };
  });
}

export type TierRepasseBar = { tier: string; amount: number };

export function getRepasseByTier(rows: RepasseRow[]): TierRepasseBar[] {
  const byTier = new Map<string, number>();
  for (const r of rows) {
    byTier.set(r.tier, (byTier.get(r.tier) ?? 0) + r.repasseAmount);
  }
  return [...byTier.entries()]
    .map(([tier, amount]) => ({ tier, amount }))
    .sort((a, b) => b.amount - a.amount);
}
