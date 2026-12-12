// Dinheiro do Incentivo em centavos inteiros. Puro (sem alias) para rodar nos testes do node.

/** 123456 → "R$ 1.234,56" (negativo: "-R$ 12,00"). */
export function formatBRL(cents: number): string {
  const sinal = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const reais = Math.trunc(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sinal}R$ ${reais},${String(abs % 100).padStart(2, "0")}`;
}

/** Valor em reais (numeric do banco) → centavos inteiros, sem erro de ponto flutuante. */
export function reaisParaCentavos(reais: number | string): number {
  return Math.round(Number(reais) * 100);
}
