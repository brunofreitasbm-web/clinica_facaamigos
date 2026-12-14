// PURO (sem alias `@/`): roda em node --test. Regras do Asaas -> faturas do sistema.

export type FaturaStatus = "pendente" | "pago" | "atrasado" | "cancelado";

/** Evento do webhook -> status da fatura (null = ignorar). */
export function statusDoEvento(evento: string): FaturaStatus | null {
  switch (evento) {
    case "PAYMENT_RECEIVED":
    case "PAYMENT_CONFIRMED":
      return "pago";
    case "PAYMENT_OVERDUE":
      return "atrasado";
    case "PAYMENT_DELETED":
    case "PAYMENT_REFUNDED":
      return "cancelado";
    case "PAYMENT_RESTORED":
      return "pendente";
    default:
      return null;
  }
}

/** Status da cobrança no Asaas (consulta/reconciliação) -> status da fatura. */
export function statusDaCobranca(status: string): FaturaStatus | null {
  if (["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(status)) return "pago";
  if (status === "OVERDUE") return "atrasado";
  if (["DELETED", "REFUNDED"].includes(status)) return "cancelado";
  if (status === "PENDING") return "pendente";
  return null;
}

/** Fatura paga nunca muda por evento do Asaas (nem cancelamento: dar baixa manual cancela o boleto lá). */
export function podeMudar(atual: string, novo: FaturaStatus): boolean {
  if (atual === novo || atual === "pago") return false;
  if (atual === "cancelado") return novo === "pendente";
  return true;
}

export function metodoPago(billingType: string | undefined): string | null {
  if (billingType === "BOLETO") return "boleto";
  if (billingType === "PIX") return "pix";
  if (billingType === "CREDIT_CARD") return "cartao";
  return null;
}

export type Pagador = { nome: string; cpf: string; email: string | null; telefone: string | null };
type Responsavel = { full_name: string | null; cpf: string | null; email: string | null; phone: string | null; is_financial: boolean | null };

const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Responsável financeiro com CPF; senão qualquer responsável com CPF; senão o próprio paciente. */
export function escolherPagador(
  paciente: { full_name: string; cpf: string | null },
  responsaveis: Responsavel[],
): Pagador | null {
  const comCpf = responsaveis.filter((g) => g.full_name && digitos(g.cpf).length === 11);
  const g = comCpf.find((x) => x.is_financial) ?? comCpf[0];
  const base = g ? { nome: g.full_name!, cpf: digitos(g.cpf), email: g.email, telefone: g.phone } : null;
  if (base) return { ...base, email: base.email?.trim() || null, telefone: digitos(base.telefone) || null };
  return digitos(paciente.cpf).length === 11
    ? { nome: paciente.full_name, cpf: digitos(paciente.cpf), email: null, telefone: null }
    : null;
}

/** Asaas rejeita vencimento no passado: boleto de fatura vencida sai para hoje. */
export function vencimentoValido(due: string, hoje: string): string {
  return due < hoje ? hoje : due;
}

export function corpoCobranca(args: {
  customer: string;
  invoiceId: string;
  valor: number;
  vencimento: string;
  descricao: string;
  multaPct: number;
  jurosMesPct: number;
  /** Desconto de pontualidade: % válido até `diasAntes` dias antes do vencimento (0 = no próprio vencimento). */
  desconto?: { pct: number; diasAntes: number } | null;
}) {
  return {
    customer: args.customer,
    billingType: "BOLETO",
    value: args.valor,
    dueDate: args.vencimento,
    description: args.descricao,
    externalReference: args.invoiceId,
    ...(args.multaPct > 0 && { fine: { value: args.multaPct } }),
    ...(args.jurosMesPct > 0 && { interest: { value: args.jurosMesPct } }),
    ...(args.desconto && args.desconto.pct > 0 && {
      discount: { value: args.desconto.pct, dueDateLimitDays: args.desconto.diasAntes, type: "PERCENTAGE" },
    }),
  };
}

/** Nova data de vencimento pedida pela equipe: formato AAAA-MM-DD, de hoje até 90 dias à frente. */
export function novaDataValida(nova: string, hoje: string): { ok: true } | { ok: false; erro: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nova) || Number.isNaN(Date.parse(`${nova}T00:00:00Z`))) return { ok: false, erro: "Escolha uma data válida." };
  if (nova < hoje) return { ok: false, erro: "A nova data não pode ser anterior a hoje." };
  const max = new Date(`${hoje}T00:00:00Z`);
  max.setUTCDate(max.getUTCDate() + 90);
  if (nova > max.toISOString().slice(0, 10)) return { ok: false, erro: "Escolha uma data de até 90 dias." };
  return { ok: true };
}
