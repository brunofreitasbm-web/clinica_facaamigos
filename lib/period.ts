// Aritmética de calendário civil (`YYYY-MM-DD` / `YYYY-MM`): dias, semana e
// mês. Sem fuso e sem dependências, para rodar também em
// `node --test --experimental-strip-types`. "Hoje" e conversão civil <-> instante
// ficam em lib/timezone.ts.

const pad2 = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` + `n` dias corridos (pode ser negativo). */
export function addCalendarDays(dateStr: string, n: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10);
}

/** Segunda-feira (`YYYY-MM-DD`) da semana civil que contém `dateStr`. */
export function mondayOf(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addCalendarDays(dateStr, dow === 0 ? -6 : 1 - dow);
}

/** Dia 1 do mês de `civil` (`YYYY-MM` ou `YYYY-MM-DD`). */
export function monthStartOf(civil: string): string {
  const [year, month] = civil.split("-").map(Number);
  return `${year}-${pad2(month)}-01`;
}

/** Dia 1 do mês seguinte ao de `civil` (`YYYY-MM` ou `YYYY-MM-DD`). */
export function nextMonthStartOf(civil: string): string {
  const [year, month] = civil.split("-").map(Number);
  return `${month === 12 ? year + 1 : year}-${pad2(month === 12 ? 1 : month + 1)}-01`;
}

/** Dia 1 do mês anterior ao de `civil` (`YYYY-MM` ou `YYYY-MM-DD`). */
export function previousMonthStartOf(civil: string): string {
  const [year, month] = civil.split("-").map(Number);
  const prev = new Date(Date.UTC(year, month - 2, 1));
  return `${prev.getUTCFullYear()}-${pad2(prev.getUTCMonth() + 1)}-01`;
}

/** Início do mês e início (exclusivo) do próximo, a partir de uma data civil. */
export function monthBounds(today: string): { monthStart: string; nextMonthStart: string } {
  return { monthStart: monthStartOf(today), nextMonthStart: nextMonthStartOf(today) };
}

/** `[start, end)` do mês de competência (`YYYY-MM`). */
export function monthRange(competenceMonth: string): { start: string; end: string } {
  return { start: monthStartOf(competenceMonth), end: nextMonthStartOf(competenceMonth) };
}
