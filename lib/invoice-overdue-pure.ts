// Faturas de contratos particulares (Gestor > Contratos). A tela só mostrava o mês
// corrente: fatura vencida em mês anterior sumia e ficava sem baixa (CTR-01).

import { monthBounds } from "./period.ts";

type InvoiceLike = { due_date: string; status: string };

export { monthBounds };

/** Faturas em aberto (pendente ou atrasada) que venceram antes deste mês, as mais antigas primeiro. */
export function overdueInvoices<T extends InvoiceLike>(invoices: T[], monthStart: string): T[] {
  return invoices
    .filter((i) => i.due_date < monthStart && (i.status === "pendente" || i.status === "atrasado"))
    .sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));
}

function utcDay(civil: string): number {
  const [y, m, d] = civil.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Dias de atraso entre duas datas civis AAAA-MM-DD (0 se ainda não venceu). */
export function daysLate(dueDate: string, today: string): number {
  return Math.max(0, Math.round((utcDay(today) - utcDay(dueDate)) / 86_400_000));
}
