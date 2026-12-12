import { hoursBetween } from "@/lib/metric-compute";
import type { Supa } from "@/lib/supa";

/** Base do comparativo (regra 1) dos cartões do topo da aba Operacional. */
export type OperacionalBaseline = {
  sessionsThisMonth: number;
  roomOccupancyPct: number | null;
  nps: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Mesmos dias corridos do mês anterior (dia 1 até o dia de hoje, limitado ao tamanho
 * do mês anterior): o mês corrente está pela metade, então compará-lo com o mês anterior
 * inteiro mostraria queda toda semana.
 */
export function elapsedWindowOfPreviousMonth(now: Date): { startISO: string; endISO: string; days: number } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const daysInPrevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
  const days = Math.min(now.getUTCDate(), daysInPrevMonth);
  return { startISO: start.toISOString(), endISO: new Date(start.getTime() + days * DAY_MS).toISOString(), days };
}

/** Segundas a sextas entre os `days` primeiros dias a partir de `startISO` (sem calendário de feriados, como a ocupação atual). */
export function businessDaysInWindow(startISO: string, days: number): number {
  const start = new Date(startISO).getTime();
  let count = 0;
  for (let i = 0; i < days; i++) {
    const dow = new Date(start + i * DAY_MS).getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
  }
  return count;
}

/** Mesma conta do cartão de salas: 8h úteis por sala por dia útil; teto de 100%. */
export function occupancyPct(realizedHours: number, rooms: number, businessDays: number): number | null {
  const capacity = rooms * businessDays * 8;
  return capacity > 0 ? Math.min(100, Math.round((realizedHours / capacity) * 100)) : null;
}

/**
 * Números do mês anterior (mesma janela de dias) para os cartões Sessões e Salas, e a
 * nota média de satisfação até o dia 1 do mês corrente. Três consultas em paralelo,
 * só as colunas usadas. Pacientes ativos e terapeutas em contrato são saldo de hoje,
 * sem histórico no banco: ficam sem base.
 */
export async function getOperacionalBaseline(supabase: Supa, clinicId: string, now = new Date()): Promise<OperacionalBaseline> {
  const { startISO, endISO, days } = elapsedWindowOfPreviousMonth(now);
  const monthStartISO = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const [{ data: sessions }, { count: rooms }, { data: surveys }] = await Promise.all([
    supabase
      .from("appointments")
      .select("starts_at, ends_at, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .eq("status", "realizada")
      .gte("starts_at", startISO)
      .lt("starts_at", endISO),
    supabase.from("rooms").select("id", { count: "exact", head: true }).eq("clinic_id", clinicId),
    supabase.from("survey_responses").select("nps_score").lt("submitted_at", monthStartISO),
  ]);

  const list = sessions ?? [];
  const hours = list.reduce((sum, a) => sum + hoursBetween(a.starts_at, a.ends_at), 0);
  const scores = (surveys ?? []).map((s) => s.nps_score).filter((s): s is number => s != null);

  return {
    sessionsThisMonth: list.length,
    roomOccupancyPct: occupancyPct(hours, rooms ?? 0, businessDaysInWindow(startISO, days)),
    nps: scores.length > 0 ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null,
  };
}
