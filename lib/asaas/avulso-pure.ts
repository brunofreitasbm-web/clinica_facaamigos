// PURO (sem alias `@/`): validação do valor digitado em "Cobrar" avulso.

/** Aceita "150", "150,50" ou "1.250,00". Entre R$ 5 e R$ 5.000 (o Asaas recusa abaixo de R$ 5). */
export function valorAvulsoValido(texto: string): { ok: true; valor: number } | { ok: false; erro: string } {
  const limpo = texto.trim().replace(/[R$\s]/g, "");
  const n = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, erro: "Informe o valor da cobrança, por exemplo 150,00." };
  if (n < 5) return { ok: false, erro: "O valor mínimo da cobrança é R$ 5,00." };
  if (n > 5000) return { ok: false, erro: "Para valores acima de R$ 5.000,00, fale com a gestão." };
  return { ok: true, valor: Math.round(n * 100) / 100 };
}
