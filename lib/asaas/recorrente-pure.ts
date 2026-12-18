// PURO (sem alias `@/`): regras do pagamento recorrente por assinatura no Asaas.

/** Assinatura mensal "perguntar ao cliente": a família escolhe cartão ou PIX Automático (oferecido pelo Asaas) no link. */
export function corpoAssinatura(a: { customer: string; contractId: string; valor: number; proximoVencimento: string; descricao: string }) {
  return {
    customer: a.customer,
    billingType: "UNDEFINED",
    value: a.valor,
    nextDueDate: a.proximoVencimento,
    cycle: "MONTHLY",
    description: a.descricao,
    externalReference: a.contractId,
  };
}

/** Mesmo dia do mês seguinte (dia 31 vira o último dia do mês curto). */
export function mesSeguinte(dataIso: string, dia?: number): string {
  const [ano, mes, d] = dataIso.split("-").map(Number);
  const alvoDia = dia ?? d;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate(); // último dia do mês seguinte
  const m = new Date(Date.UTC(ano, mes, 1));
  return `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(alvoDia, ultimo)).padStart(2, "0")}`;
}

type Pagamento = { id: string; status: string; dueDate?: string };

/** A cobrança da assinatura que cai no mesmo mês do vencimento da fatura (ignora as removidas). */
export function pagamentoDoMes<T extends Pagamento>(pagamentos: T[], vencimento: string): T | null {
  const mes = vencimento.slice(0, 7);
  return pagamentos.find((p) => p.dueDate?.slice(0, 7) === mes && p.status !== "DELETED") ?? null;
}

/**
 * Primeiro vencimento da assinatura: a fatura aberta ainda sem cobrança (se houver) ou o mês seguinte à última
 * fatura que já tem boleto. Nunca no passado: o Asaas recusa.
 */
export function primeiroVencimento(faturas: { due_date: string; temCobranca: boolean }[], hoje: string, diaPadrao: number): string {
  const ordenadas = [...faturas].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const semCobranca = ordenadas.find((f) => !f.temCobranca);
  if (semCobranca) return semCobranca.due_date < hoje ? hoje : semCobranca.due_date;
  const ultima = ordenadas.at(-1)?.due_date ?? hoje;
  let prox = mesSeguinte(ultima, diaPadrao);
  while (prox < hoje) prox = mesSeguinte(prox, diaPadrao);
  return prox;
}
