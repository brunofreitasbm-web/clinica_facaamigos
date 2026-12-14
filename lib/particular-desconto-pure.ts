// PURO: mensalidade particular com desconto de pontualidade. Testado em tests/particular-desconto-pure.test.ts.

const pad = (n: number) => String(n).padStart(2, "0");

export function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** Data (AAAA-MM-DD) do dia `dia` no mês de referência (AAAA-MM-DD), limitando ao último dia do mês. */
export function dataDoMes(referencia: string, dia: number): string {
  const [a, m] = referencia.split("-").map(Number);
  return `${a}-${pad(m)}-${pad(Math.min(Math.max(dia, 1), ultimoDiaDoMes(a, m)))}`;
}

export type RegraDesconto = { pct: number; ateDia: number } | null;

/** Regra válida: % entre 0 e 100 (exclusivo de 0) e dia limite de 1 a 31 não depois do vencimento. */
export function regraValida(pct: number | null | undefined, ateDia: number | null | undefined, diaVencimento: number): RegraDesconto {
  if (!pct || !ateDia || pct <= 0 || pct >= 100) return null;
  if (!Number.isInteger(ateDia) || ateDia < 1 || ateDia > diaVencimento) return null;
  return { pct, ateDia };
}

/** Regra do contrato; campos nulos usam o padrão da clínica. */
export function regraEfetiva(
  contrato: { desconto_pct: number | null; desconto_ate_dia: number | null },
  padrao: { desconto_pct: number | null; desconto_ate_dia: number | null },
  diaVencimento: number,
): RegraDesconto {
  return regraValida(contrato.desconto_pct ?? padrao.desconto_pct, contrato.desconto_ate_dia ?? padrao.desconto_ate_dia, diaVencimento);
}

export function valorComDesconto(cheio: number, pct: number): number {
  return Math.round(cheio * (1 - pct / 100) * 100) / 100;
}

/** Desconto vale se a data do pagamento é até a data limite (inclusive). Datas AAAA-MM-DD. */
export function descontoVigente(dataPagamento: string, limite: string | null): boolean {
  return !!limite && dataPagamento.slice(0, 10) <= limite;
}

/** Valor a receber numa data: com desconto até o limite, cheio depois. */
export function valorNaData(cheio: number, pct: number | null, limite: string | null, dataPagamento: string): number {
  return pct && descontoVigente(dataPagamento, limite) ? valorComDesconto(cheio, pct) : cheio;
}

/** Dias entre o limite do desconto e o vencimento (campo `dueDateLimitDays` do Asaas). */
export function diasAntesDoVencimento(limite: string, vencimento: string): number {
  const d = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.max(0, Math.round((d(vencimento) - d(limite)) / 86_400_000));
}

/** Regra em uma linha para o card: "5% se pagar até o dia 5". */
export function regraTexto(pct: number, ateDia: number): string {
  return `${pct}% se pagar até o dia ${ateDia}`;
}

/** Texto da fatura/card: "5% de desconto até 05/12". */
export function descontoTexto(pct: number, limite: string): string {
  return `${pct}% de desconto até ${limite.slice(8, 10)}/${limite.slice(5, 7)}`;
}
