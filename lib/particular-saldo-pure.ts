// PURO (sem alias `@/`): saldo de sessões do pacote particular. Testado em tests/particular-saldo-pure.test.ts.

export type SaldoSituacao = "ok" | "acabando" | "zerado" | "negativo";

/** Quantas sessões restantes ainda contam como "acabando". */
export const LIMITE_ACABANDO = 2;

export function saldo(comprado: number, consumido: number): number {
  return Math.round(comprado) - Math.round(consumido);
}

export function situacaoSaldo(s: number): SaldoSituacao {
  if (s < 0) return "negativo";
  if (s === 0) return "zerado";
  return s <= LIMITE_ACABANDO ? "acabando" : "ok";
}

const plural = (n: number) => `${n} ${Math.abs(n) === 1 ? "sessão" : "sessões"}`;

/** Título do saldo no card do paciente. */
export function saldoTitulo(s: number): string {
  return s < 0 ? `Saldo: ${plural(s)} (além do pacote)` : `Saldo: ${plural(s)}`;
}

/** Aviso com a próxima ação; null quando não precisa de ação. */
export function avisoSaldo(s: number): string | null {
  switch (situacaoSaldo(s)) {
    case "negativo":
      return "Sessões além do pacote: Renovar pacote";
    case "zerado":
      return "Pacote zerado: Renovar pacote";
    case "acabando":
      return `Saldo acabando (${plural(s)}): Renovar pacote`;
    default:
      return null;
  }
}

/** Linha compacta do comparativo (regra 1 do AGENTS.md): "comprou 8 · usou 5 · mês anterior 6". */
export function saldoComparativo(comprado: number, consumido: number, consumidoMesAnterior: number): string {
  return `comprou ${comprado} · usou ${consumido} · mês anterior ${consumidoMesAnterior}`;
}

/** Aviso para o terapeuta depois do checkout; null quando sobra folga. */
export function avisoCheckout(s: number): string {
  const situacao = situacaoSaldo(s);
  if (situacao === "ok") return `Restam ${plural(s)} no pacote.`;
  if (situacao === "acabando") return `Restam ${plural(s)} no pacote. Avise a supervisão para renovar.`;
  return "Pacote acabando: avise a supervisão para renovar.";
}
