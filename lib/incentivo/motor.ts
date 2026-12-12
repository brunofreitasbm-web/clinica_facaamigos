// Motor do Incentivo: só a mecânica. Nenhum percentual, valor, nome de função ou prazo mora aqui;
// tudo chega por parâmetro, vindo da configuração da clínica. Dinheiro em centavos inteiros,
// percentual em pontos-base (100 = 1%). Datas em "AAAA-MM-DD" (comparam como texto).

const BP = 10_000;

function inteiroNaoNegativo(valor: number, nome: string) {
  if (!Number.isInteger(valor) || valor < 0) throw new Error(`${nome} deve ser um inteiro maior ou igual a zero.`);
}

/** Parte da mensalidade recebida que a função leva, arredondada ao centavo. */
export function valorTotal(baseCents: number, percentBp: number): number {
  inteiroNaoNegativo(baseCents, "base");
  inteiroNaoNegativo(percentBp, "percentual");
  return Math.round((baseCents * percentBp) / BP);
}

/**
 * Divide o total em duas parcelas: a primeira (pagamento confirmado) leva o peso informado e a
 * segunda (meta de presença) fica com o resto, então a soma fecha sempre no total.
 */
export function dividirParcelas(totalCents: number, primeiraBp: number): [number, number] {
  inteiroNaoNegativo(totalCents, "total");
  if (!Number.isInteger(primeiraBp) || primeiraBp < 0 || primeiraBp > BP) {
    throw new Error("O peso da primeira parcela deve ficar entre 0 e 10000.");
  }
  const primeira = Math.round((totalCents * primeiraBp) / BP);
  return [primeira, totalCents - primeira];
}

export interface MetaDePresenca {
  exigidas: number;
  atingida: boolean;
}

/**
 * A meta é sobre as sessões do pacote no mês. Falta justificada não penaliza: sai do divisor.
 * Sem nenhuma sessão realizada a meta nunca é atingida.
 */
export function metaDePresenca(input: {
  realizadas: number;
  contratadas: number;
  justificadas: number;
  metaBp: number;
}): MetaDePresenca {
  const base = Math.max(input.contratadas - input.justificadas, 0);
  const exigidas = Math.ceil((base * input.metaBp) / BP);
  return { exigidas, atingida: input.realizadas > 0 && input.realizadas >= exigidas };
}

export interface Atribuicao {
  pacienteId: string;
  funcaoId: string;
  pessoaId: string;
  percentBp: number;
}

/**
 * A mesma pessoa não acumula funções no mesmo paciente: fica a de maior percentual
 * (em empate, a de menor id, para o resultado não mudar de uma apuração para outra).
 */
export function semAcumulo<T extends Atribuicao>(atribuicoes: readonly T[]): T[] {
  const melhor = new Map<string, T>();
  for (const a of atribuicoes) {
    const chave = `${a.pacienteId}|${a.pessoaId}`;
    const atual = melhor.get(chave);
    if (
      !atual ||
      a.percentBp > atual.percentBp ||
      (a.percentBp === atual.percentBp && a.funcaoId < atual.funcaoId)
    ) {
      melhor.set(chave, a);
    }
  }
  return [...melhor.values()];
}

/** O pagamento só gera incentivo dentro da campanha e dentro do período em que o paciente esteve marcado. */
export function dentroDaJanela(input: {
  pagoEm: string;
  inicio: string;
  fim: string;
  marcadoDesde: string;
  marcadoAte?: string | null;
}): boolean {
  const de = input.marcadoDesde > input.inicio ? input.marcadoDesde : input.inicio;
  if (input.pagoEm < de || input.pagoEm > input.fim) return false;
  if (input.marcadoAte && input.pagoEm > input.marcadoAte) return false;
  return true;
}

/** Diferença a lançar para o gerado bater com o devido (negativa devolve, positiva acrescenta). */
export function ajusteDeCompensacao(input: { jaGerado: number; devido: number }): number {
  return input.devido - input.jaGerado;
}
