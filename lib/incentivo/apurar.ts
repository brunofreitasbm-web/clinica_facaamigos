// Apuração do Incentivo: dado o que já aconteceu (cobranças, presença, marcações, quem ocupa cada
// função e o que já foi lançado), diz quais lançamentos novos nascem. Função pura: quem chama
// grava. Rodar de novo com o resultado já gravado devolve lista vazia (idempotente).
import { ajusteDeCompensacao, dentroDaJanela, dividirParcelas, metaDePresenca, semAcumulo, valorTotal } from "./motor.ts";
import type { Atribuicao } from "./motor.ts";

export interface Campanha {
  inicio: string;
  fim: string;
  /** Peso da primeira parcela (pagamento confirmado); a segunda (presença) leva o resto. */
  primeiraBp: number;
  metaBp: number;
}

export interface CobrancaApuracao {
  id: string;
  pacienteId: string;
  competencia: string;
  status: "em_aberto" | "pago" | "cancelada";
  /** Valor efetivamente recebido, em centavos. */
  recebidoCents: number;
  pagoEm: string | null;
  contratadas: number;
  realizadas: number;
  justificadas: number;
}

export interface Inclusao {
  pacienteId: string;
  desde: string;
  ate: string | null;
}

export interface Lancamento {
  cobrancaId: string;
  pacienteId: string;
  funcaoId: string;
  pessoaId: string;
  /** 1 = pagamento confirmado, 2 = meta de presença, 0 = ajuste de compensação. */
  parcela: 0 | 1 | 2;
  tipo: "normal" | "ajuste";
  /** Retrato da época do lançamento: mudar a configuração depois não o altera. */
  percentBp: number;
  baseCents: number;
  totalCents: number;
  valorCents: number;
  /** Mês (primeiro dia) em que o valor entra no fechamento. */
  competencia: string;
}

export interface EntradaApuracao {
  campanha: Campanha;
  /** "AAAA-MM-DD" de hoje na clínica. */
  hoje: string;
  /** Primeiro mês do Incentivo ainda não fechado. */
  competenciaAberta: string;
  cobrancas: readonly CobrancaApuracao[];
  inclusoes: readonly Inclusao[];
  /** Quem ocupa cada função em cada paciente, com o percentual de hoje. */
  atribuicoes: readonly Atribuicao[];
  lancamentos: readonly Lancamento[];
}

const mesDe = (data: string) => `${data.slice(0, 7)}-01`;
const maior = (a: string, b: string) => (a > b ? a : b);

export function apurar(entrada: EntradaApuracao): Lancamento[] {
  const novos: Lancamento[] = [];
  const todos: Lancamento[] = [...entrada.lancamentos];
  const { campanha, competenciaAberta } = entrada;

  for (const c of entrada.cobrancas) {
    const dela = () => todos.filter((l) => l.cobrancaId === c.id);

    if (c.status === "cancelada") {
      // Mensalidade que deixou de valer: devolve o que já foi gerado, uma vez só.
      const porFuncao = new Map<string, Lancamento[]>();
      for (const l of dela()) porFuncao.set(l.funcaoId, [...(porFuncao.get(l.funcaoId) ?? []), l]);
      for (const ls of porFuncao.values()) {
        const jaGerado = ls.reduce((soma, l) => soma + l.valorCents, 0);
        const delta = ajusteDeCompensacao({ jaGerado, devido: 0 });
        if (delta === 0) continue;
        const ref = ls.find((l) => l.parcela === 1) ?? ls[0];
        const ajuste: Lancamento = {
          ...ref,
          parcela: 0,
          tipo: "ajuste",
          valorCents: delta,
          competencia: competenciaAberta,
        };
        novos.push(ajuste);
        todos.push(ajuste);
      }
      continue;
    }

    if (c.status !== "pago" || !c.pagoEm) continue;
    const pagoEm = c.pagoEm;

    // Parcela 1: pagamento confirmado, dentro da campanha e de uma marcação do paciente.
    const marcado = entrada.inclusoes.some(
      (i) =>
        i.pacienteId === c.pacienteId &&
        dentroDaJanela({
          pagoEm,
          inicio: campanha.inicio,
          fim: campanha.fim,
          marcadoDesde: i.desde,
          marcadoAte: i.ate,
        }),
    );
    if (marcado) {
      const atribs = semAcumulo(entrada.atribuicoes.filter((a) => a.pacienteId === c.pacienteId));
      for (const a of atribs) {
        if (a.percentBp <= 0) continue;
        // Uma primeira parcela por função e cobrança, mesmo que a pessoa da função mude depois.
        if (dela().some((l) => l.parcela === 1 && l.funcaoId === a.funcaoId)) continue;
        const total = valorTotal(c.recebidoCents, a.percentBp);
        const [primeira] = dividirParcelas(total, campanha.primeiraBp);
        const l: Lancamento = {
          cobrancaId: c.id,
          pacienteId: c.pacienteId,
          funcaoId: a.funcaoId,
          pessoaId: a.pessoaId,
          parcela: 1,
          tipo: "normal",
          percentBp: a.percentBp,
          baseCents: c.recebidoCents,
          totalCents: total,
          valorCents: primeira,
          competencia: maior(mesDe(pagoEm), competenciaAberta),
        };
        novos.push(l);
        todos.push(l);
      }
    }

    // Parcela 2: meta de presença, sobre o retrato da primeira parcela (pessoa e percentual da época).
    const meta = metaDePresenca({
      realizadas: c.realizadas,
      contratadas: c.contratadas,
      justificadas: c.justificadas,
      metaBp: campanha.metaBp,
    });
    if (!meta.atingida) continue;
    for (const primeira of dela().filter((l) => l.parcela === 1 && l.tipo === "normal")) {
      if (dela().some((l) => l.parcela === 2 && l.funcaoId === primeira.funcaoId)) continue;
      const [, segunda] = dividirParcelas(primeira.totalCents, campanha.primeiraBp);
      const l: Lancamento = { ...primeira, parcela: 2, valorCents: segunda, competencia: competenciaAberta };
      novos.push(l);
      todos.push(l);
    }
  }
  return novos;
}
