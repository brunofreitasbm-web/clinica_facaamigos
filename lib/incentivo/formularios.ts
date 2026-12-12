// Leitura e exibição de percentuais e de competências (mês) do Incentivo. Sem valor fixo.

/** "2,5", "2.5" ou "75%" → pontos-base (250, 7500). Devolve null se não for de 0 a 100 com até duas casas. */
export function lerPercentual(entrada: string): number | null {
  const limpo = entrada.replace(/%|\s/g, "");
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(limpo)) return null;
  const [inteiro, decimal = ""] = limpo.replace(",", ".").split(".");
  const bp = Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));
  return bp >= 0 && bp <= 10_000 ? bp : null;
}

/** Pontos-base → "2,5%", sem zeros à direita. */
export function formatarPercentual(bp: number): string {
  const inteiro = Math.trunc(bp / 100);
  const resto = bp % 100;
  if (resto === 0) return `${inteiro}%`;
  const decimal = String(resto).padStart(2, "0").replace(/0$/, "");
  return `${inteiro},${decimal}%`;
}

/** "AAAA-MM-DD" → "AAAA-MM-01". */
export const mesDe = (data: string) => `${data.slice(0, 7)}-01`;

/** Soma meses a um "AAAA-MM-01". */
export function somarMeses(mes: string, n: number): string {
  const ano = Number(mes.slice(0, 4));
  const indice = ano * 12 + (Number(mes.slice(5, 7)) - 1) + n;
  const a = Math.floor(indice / 12);
  const m = (indice % 12) + 1;
  return `${a}-${String(m).padStart(2, "0")}-01`;
}

/** Primeiro mês do Incentivo ainda aberto: o mês de hoje, ou o seguinte enquanto estiver fechado. */
export function competenciaAberta(hoje: string, fechadas: readonly string[]): string {
  let mes = mesDe(hoje);
  const fechado = new Set(fechadas);
  while (fechado.has(mes)) mes = somarMeses(mes, 1);
  return mes;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "2026-02-01" → "fevereiro de 2026". */
export function nomeDoMes(mes: string): string {
  return `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
}
