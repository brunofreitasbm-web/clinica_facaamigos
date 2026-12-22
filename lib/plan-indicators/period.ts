import { addCalendarDays, monthRange, previousMonthStartOf } from "@/lib/period";

/** Antes disso o PDV tem importação errada (jun a ago/2026); a série confiável começa aqui. */
export const SERIES_START = "2026-09";

export type DayWindow = { start: string; end: string };

export type PlanPeriod = {
  month: string;
  previousMonth: string;
  /** Mês ainda em andamento: os números vão até ontem. */
  open: boolean;
  /** Dias fechados do mês, com as duas pontas incluídas. null no dia 1º (nada fechado ainda). */
  window: DayWindow | null;
  /** Mês anterior inteiro, ou só os mesmos dias quando o mês está em andamento. */
  previousWindow: DayWindow | null;
};

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/**
 * Mês da tela. Sem escolha, abre no mês atual; na primeira semana, no mês que acabou de
 * fechar, que é o assunto da reunião mensal.
 */
export function resolvePlanMonth(param: string | string[] | undefined, today: string): string {
  const current = today.slice(0, 7);
  const value = Array.isArray(param) ? param[0] : param;
  if (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= SERIES_START && value <= current) return value;
  const suggested = Number(today.slice(8, 10)) <= 7 ? shiftMonth(current, -1) : current;
  return suggested < SERIES_START ? SERIES_START : suggested;
}

export function planPeriod(month: string, today: string): PlanPeriod {
  const { start, end } = monthRange(month);
  const lastDay = addCalendarDays(end, -1);
  const yesterday = addCalendarDays(today, -1);
  const open = month === today.slice(0, 7);
  const previousMonth = previousMonthStartOf(month).slice(0, 7);
  if (open && yesterday < start) return { month, previousMonth, open, window: null, previousWindow: null };

  const windowEnd = open ? yesterday : lastDay;
  const previousStart = `${previousMonth}-01`;
  const previousLast = addCalendarDays(start, -1);
  const sameDay = `${previousMonth}-${windowEnd.slice(8, 10)}`;
  return {
    month,
    previousMonth,
    open,
    window: { start, end: windowEnd },
    previousWindow:
      previousMonth < SERIES_START
        ? null
        : { start: previousStart, end: open && sameDay < previousLast ? sameDay : previousLast },
  };
}
