// Totais do Incentivo a partir dos lançamentos. Função pura: a tela só mostra.

export interface LinhaResumo {
  charge_id: string;
  role_id: string;
  profile_id: string;
  installment: 0 | 1 | 2;
  kind: "normal" | "ajuste";
  total_cents: number;
  amount_cents: number;
  competence: string;
}

export function resumirMes(linhas: readonly LinhaResumo[], mes: string) {
  const doMes = linhas.filter((l) => l.competence === mes);
  const soma = (f: (l: LinhaResumo) => boolean) => doMes.filter(f).reduce((s, l) => s + l.amount_cents, 0);
  const porPessoa: Record<string, number> = {};
  for (const l of doMes) porPessoa[l.profile_id] = (porPessoa[l.profile_id] ?? 0) + l.amount_cents;
  return {
    totalCents: soma(() => true),
    primeiraCents: soma((l) => l.installment === 1),
    segundaCents: soma((l) => l.installment === 2),
    ajustesCents: soma((l) => l.installment === 0),
    porPessoa,
  };
}

/** Segunda parcela que ainda depende da presença: mensalidade paga, meta ainda não cumprida, sem ajuste. */
export function aguardandoPresenca(linhas: readonly LinhaResumo[]) {
  const porPessoa: Record<string, number> = {};
  let totalCents = 0;
  for (const p of linhas.filter((l) => l.installment === 1 && l.kind === "normal")) {
    const mesma = (l: LinhaResumo) => l.charge_id === p.charge_id && l.role_id === p.role_id;
    if (linhas.some((l) => mesma(l) && (l.installment === 2 || l.installment === 0))) continue;
    const falta = p.total_cents - p.amount_cents;
    if (falta <= 0) continue;
    totalCents += falta;
    porPessoa[p.profile_id] = (porPessoa[p.profile_id] ?? 0) + falta;
  }
  return { totalCents, porPessoa };
}

export type Comparativo =
  | { sentido: "alta" | "queda" | "igual"; pontos: number }
  | { sentido: "sem_base"; pontos: 0 };

/** Variação sobre o mês anterior (regra de KPI do projeto: nunca um número sem referência). */
export function comparativo(atual: number, anterior: number): Comparativo {
  if (anterior <= 0) return { sentido: "sem_base", pontos: 0 };
  const pontos = Math.round((Math.abs(atual - anterior) * 100) / anterior);
  if (atual === anterior) return { sentido: "igual", pontos: 0 };
  return { sentido: atual > anterior ? "alta" : "queda", pontos };
}
