import type { FinUnitSlug } from "./types";

export type PosUnitSlug = Exclude<FinUnitSlug, "clinica">;

/** Cada loja é uma unidade própria no PDV (fa_kiosk_units). */
export const POS_UNIT_ID: Record<PosUnitSlug, string> = {
  playground: "11111111-1111-1111-1111-111111111111",
  playground_grao_para: "5fc99a57-81ee-4232-a105-1fcb4634cef4",
  circuito: "e43ba7a8-bd5f-47ad-b81d-dae7ea19d504",
};

export function isPosUnitSlug(slug: string): slug is PosUnitSlug {
  return Object.hasOwn(POS_UNIT_ID, slug);
}

/** Retorno de `fa_mcp_faturamento` (função agregada do PDV, sem dado pessoal). */
export type PosRevenueReport = {
  por_dia: { data: string; unit_id: string; pedidos: number; total_cents: number }[];
  por_forma_pagamento: { forma: string; total_cents: number }[];
};

const METHODS = ["DINHEIRO", "PIX", "CREDITO", "DEBITO", "VOUCHER"] as const;
export type PosMethod = (typeof METHODS)[number];

/**
 * Receita = total do PEDIDO pago (já com desconto), nunca a soma dos itens, que fica
 * acima do que o cliente pagou. Entrada de caixa = pagamentos desses pedidos.
 */
export function summarizePosMonth(report: PosRevenueReport): {
  receitaBruta: number;
  entradaCaixa: number;
  porMetodo: Record<PosMethod, number>;
} {
  const porMetodo = Object.fromEntries(METHODS.map((m) => [m, 0])) as Record<PosMethod, number>;
  let entradaCents = 0;
  for (const p of report.por_forma_pagamento) {
    const cents = Number(p.total_cents);
    entradaCents += cents;
    if (Object.hasOwn(porMetodo, p.forma)) porMetodo[p.forma as PosMethod] = cents / 100;
  }
  return {
    receitaBruta: report.por_dia.reduce((s, d) => s + Number(d.total_cents), 0) / 100,
    entradaCaixa: entradaCents / 100,
    porMetodo,
  };
}
