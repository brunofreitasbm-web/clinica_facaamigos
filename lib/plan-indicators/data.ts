import { createPosAdminClient } from "@/lib/finance-hub/pos-client";
import { POS_UNIT_ID, type PosRevenueReport } from "@/lib/finance-hub/pos-units";
import type { AnySupabase } from "@/lib/finance-hub/repo";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { civilDateInTimeZone } from "@/lib/timezone";
import { monthRange } from "@/lib/period";
import { SERIES_START, shiftMonth, type DayWindow, type PlanPeriod } from "./period";
import type {
  ClinicData,
  ContractRow,
  Entries,
  EntryKey,
  IndicatorConfig,
  NpsCount,
  StoreGoals,
  StoresData,
  StoreSlug,
} from "./rules";

const STORES = Object.keys(POS_UNIT_ID) as StoreSlug[];
const STORE_BY_ID = new Map(STORES.map((s) => [POS_UNIT_ID[s], s]));

/** Tudo que a tela precisa, em paralelo. Fonte que falha vira null e não derruba as outras. */
export async function loadPlanData(supabase: AnySupabase, period: PlanPeriod) {
  const [plan, stores, clinic] = await Promise.all([
    loadPlan(supabase, period),
    loadStores(period).catch((e) => fail("PDV", e)),
    loadClinic(supabase).catch((e) => fail("clínica", e)),
  ]);
  return { ...plan, stores, clinic };
}

function fail(source: string, error: unknown): null {
  console.error(`[gestor/plano] ${source}:`, error instanceof Error ? error.message : error);
  return null;
}

/** `ready: false` enquanto as tabelas do plano não existem ou estão vazias no banco. */
async function loadPlan(supabase: AnySupabase, period: PlanPeriod) {
  const [configs, entries] = await Promise.all([
    supabase.from("plan_indicators").select("key, owner, action, targets, trigger_value, trigger_from"),
    supabase
      .from("plan_indicator_entries")
      .select("key, competence_month, value")
      .in("competence_month", [`${period.month}-01`, `${period.previousMonth}-01`]),
  ]);
  if (configs.error || entries.error) fail("plano", configs.error?.message ?? entries.error?.message);
  const byKey: Entries = {};
  for (const e of entries.data ?? []) {
    (byKey[e.key as EntryKey] ??= {})[String(e.competence_month).slice(0, 7)] = Number(e.value);
  }
  return {
    ready: !configs.error && !entries.error && (configs.data ?? []).length > 0,
    configs: (configs.data ?? []).map((c) => ({
      ...c,
      trigger_value: c.trigger_value === null ? null : Number(c.trigger_value),
    })) as IndicatorConfig[],
    entries: byKey,
  };
}

async function loadStores(period: PlanPeriod): Promise<StoresData> {
  const pos = createPosAdminClient();
  if (!pos) throw new Error("conexão com o PDV não configurada");
  // 4 meses para trás cobrem as duas médias de 3 meses do Circuito.
  const first = shiftMonth(period.month, -4);
  const start = `${first < SERIES_START ? SERIES_START : first}-01`;
  const end = period.window?.end ?? monthRange(period.month).start;

  const nps = async (window: DayWindow | null, units: string[]): Promise<NpsCount> => {
    if (!window) return { answers: 0, promoters: 0, detractors: 0 };
    const { data, error } = await pos.rpc("fa_mcp_nps", { p_inicio: window.start, p_fim: window.end, p_units: units });
    if (error) throw new Error(error.message);
    const r = data as { respostas: number; promotores: number; detratores: number };
    return { answers: r.respostas, promoters: r.promotores, detractors: r.detratores };
  };

  const [revenue, goals, npsPrevious, ...npsByStore] = await Promise.all([
    pos.rpc("fa_mcp_faturamento", { p_inicio: start, p_fim: end, p_units: Object.values(POS_UNIT_ID) }),
    pos.from("fa_kiosk_unit_daily_goals").select("unit_id, weekday, goal_cents"),
    period.previousWindow ? nps(period.previousWindow, Object.values(POS_UNIT_ID)) : null,
    ...STORES.map((s) => nps(period.window, [POS_UNIT_ID[s]])),
  ]);
  if (revenue.error) throw new Error(revenue.error.message);
  if (goals.error) throw new Error(goals.error.message);

  const storeGoals: StoreGoals = {};
  for (const g of goals.data ?? []) {
    const store = STORE_BY_ID.get(g.unit_id as string);
    if (store) (storeGoals[store] ??= {})[Number(g.weekday)] = Number(g.goal_cents);
  }
  return {
    days: (revenue.data as PosRevenueReport).por_dia.flatMap((d) => {
      const store = STORE_BY_ID.get(d.unit_id);
      return store ? [{ date: d.data, store, orders: Number(d.pedidos), cents: Number(d.total_cents) }] : [];
    }),
    goals: storeGoals,
    nps: Object.fromEntries(STORES.map((s, i) => [s, npsByStore[i]])) as StoresData["nps"],
    npsPrevious,
  };
}

async function loadClinic(supabase: AnySupabase): Promise<ClinicData> {
  const [contracts, patients] = await Promise.all([
    supabase
      .from("patient_contracts")
      .select("patient_id, billing_mode, monthly_fee, status, start_date, end_date, updated_at")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("plan_type", "particular"),
    supabase
      .from("patients")
      .select("created_at, patient_insurance(is_private, insurers(name))")
      .eq("clinic_id", DEV_CLINIC_ID)
      .in("status", ["ativo", "avaliacao"]),
  ]);
  if (contracts.error) throw new Error(contracts.error.message);
  if (patients.error) throw new Error(patients.error.message);
  const civil = (iso: string) => civilDateInTimeZone(new Date(iso), CLINIC_TIMEZONE);
  type Insurance = { is_private: boolean; insurers: { name: string } | null };
  return {
    contracts: (contracts.data as ContractRow[]).map((c) => ({ ...c, updated_at: civil(c.updated_at) })),
    patients: (patients.data as unknown as { created_at: string; patient_insurance: Insurance[] }[]).map((p) => {
      const plan = p.patient_insurance.find((i) => i.insurers?.name && !i.is_private);
      return {
        created_at: civil(p.created_at),
        payer: plan?.insurers?.name ?? (p.patient_insurance.some((i) => i.is_private) ? "Particular" : null),
      };
    }),
  };
}
