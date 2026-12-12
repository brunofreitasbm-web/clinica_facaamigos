import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import { apurar, type EntradaApuracao } from "../lib/incentivo/apurar.ts";

const campanha = { inicio: "2026-01-01", fim: "2026-03-31", primeiraBp: 5_000, metaBp: 7_500 };

function entrada(sobre: Partial<EntradaApuracao> = {}): EntradaApuracao {
  return {
    campanha,
    hoje: "2026-02-20",
    competenciaAberta: "2026-02-01",
    cobrancas: [
      {
        id: "c1",
        pacienteId: "p1",
        competencia: "2026-02-01",
        status: "pago",
        recebidoCents: 100_000,
        pagoEm: "2026-02-05",
        contratadas: 8,
        realizadas: 8,
        justificadas: 0,
      },
    ],
    inclusoes: [{ pacienteId: "p1", desde: "2026-01-15", ate: null }],
    atribuicoes: [
      { pacienteId: "p1", funcaoId: "f1", pessoaId: "a", percentBp: 300 },
      { pacienteId: "p1", funcaoId: "f2", pessoaId: "b", percentBp: 200 },
    ],
    lancamentos: [],
    ...sobre,
  };
}

describe("apurar", () => {
  it("pagamento confirmado gera a primeira parcela de cada função, com retrato da época", () => {
    const novos = apurar(entrada({ cobrancas: [{ ...entrada().cobrancas[0], realizadas: 0 }] }));
    expect(novos).toHaveLength(2);
    const a = novos.find((n) => n.pessoaId === "a")!;
    expect(a).toMatchObject({
      cobrancaId: "c1",
      pacienteId: "p1",
      funcaoId: "f1",
      parcela: 1,
      tipo: "normal",
      percentBp: 300,
      baseCents: 100_000,
      totalCents: 3_000,
      valorCents: 1_500,
      competencia: "2026-02-01",
    });
  });

  it("meta de presença atingida libera a segunda parcela, e as duas somam o total", () => {
    const primeira = apurar(entrada({ cobrancas: [{ ...entrada().cobrancas[0], realizadas: 0 }] }));
    const novos = apurar(entrada({ lancamentos: primeira.map((p) => ({ ...p })) }));
    const segundas = novos.filter((n) => n.parcela === 2);
    expect(segundas).toHaveLength(2);
    const a = segundas.find((n) => n.pessoaId === "a")!;
    const a1 = primeira.find((n) => n.pessoaId === "a")!;
    expect(a.valorCents + a1.valorCents).toBe(3_000);
    expect(a.competencia).toBe("2026-02-01");
  });

  it("segunda parcela usa o percentual do retrato, não o da configuração de hoje", () => {
    const primeira = apurar(entrada({ cobrancas: [{ ...entrada().cobrancas[0], realizadas: 0 }] }));
    const novos = apurar(
      entrada({
        lancamentos: primeira,
        atribuicoes: [{ pacienteId: "p1", funcaoId: "f1", pessoaId: "a", percentBp: 999 }],
      }),
    );
    const segunda = novos.find((n) => n.parcela === 2 && n.pessoaId === "a")!;
    expect(segunda.percentBp).toBe(300);
    expect(segunda.valorCents).toBe(1_500);
  });

  it("presença abaixo da meta mantém a segunda parcela guardada", () => {
    const primeira = apurar(entrada({ cobrancas: [{ ...entrada().cobrancas[0], realizadas: 0 }] }));
    const novos = apurar(
      entrada({
        lancamentos: primeira,
        cobrancas: [{ ...entrada().cobrancas[0], realizadas: 5 }],
      }),
    );
    expect(novos.filter((n) => n.parcela === 2)).toHaveLength(0);
  });

  it("é idempotente: rodar de novo não duplica nada", () => {
    const um = apurar(entrada());
    const dois = apurar(entrada({ lancamentos: um }));
    expect(dois).toEqual([]);
  });

  it("paciente não marcado não gera incentivo", () => {
    expect(apurar(entrada({ inclusoes: [] }))).toEqual([]);
  });

  it("pagamento anterior à marcação ou fora da campanha não gera", () => {
    expect(apurar(entrada({ inclusoes: [{ pacienteId: "p1", desde: "2026-02-10", ate: null }] }))).toEqual([]);
    const fora = entrada();
    fora.cobrancas = [{ ...fora.cobrancas[0], pagoEm: "2026-04-02" }];
    expect(apurar(fora)).toEqual([]);
  });

  it("mensalidade em aberto não gera nada", () => {
    const e = entrada();
    e.cobrancas = [{ ...e.cobrancas[0], status: "em_aberto", pagoEm: null }];
    expect(apurar(e)).toEqual([]);
  });

  it("depois do fim da campanha a segunda parcela de pagamento dentro da janela ainda sai", () => {
    const primeira = apurar(entrada({ cobrancas: [{ ...entrada().cobrancas[0], pagoEm: "2026-03-30", realizadas: 0 }] }));
    expect(primeira.length).toBeGreaterThan(0);
    const novos = apurar(
      entrada({
        hoje: "2026-04-20",
        competenciaAberta: "2026-04-01",
        lancamentos: primeira,
        cobrancas: [{ ...entrada().cobrancas[0], pagoEm: "2026-03-30" }],
      }),
    );
    expect(novos.filter((n) => n.parcela === 2)).toHaveLength(2);
    expect(novos[0].competencia).toBe("2026-04-01");
  });

  it("pagamento de mês já fechado entra na competência aberta", () => {
    const novos = apurar(entrada({ competenciaAberta: "2026-03-01" }));
    expect(novos.every((n) => n.competencia === "2026-03-01")).toBe(true);
  });

  it("cobrança cancelada depois de gerada devolve o gerado em um ajuste, uma única vez", () => {
    const gerados = apurar(entrada());
    const cancelada = entrada({ lancamentos: gerados });
    cancelada.cobrancas = [{ ...cancelada.cobrancas[0], status: "cancelada" }];
    const ajustes = apurar(cancelada);
    expect(ajustes).toHaveLength(2);
    const a = ajustes.find((n) => n.pessoaId === "a")!;
    expect(a).toMatchObject({ tipo: "ajuste", parcela: 0, valorCents: -3_000 });
    expect(apurar({ ...cancelada, lancamentos: [...gerados, ...ajustes] })).toEqual([]);
  });

  it("sem acúmulo: a mesma pessoa em duas funções no paciente recebe só a maior", () => {
    const e = entrada({
      atribuicoes: [
        { pacienteId: "p1", funcaoId: "f1", pessoaId: "a", percentBp: 300 },
        { pacienteId: "p1", funcaoId: "f2", pessoaId: "a", percentBp: 200 },
      ],
    });
    const novos = apurar(e);
    expect(new Set(novos.map((n) => n.funcaoId))).toEqual(new Set(["f1"]));
  });

  it("função sem pessoa não gera lançamento (fica de fora, sem erro)", () => {
    const e = entrada({ atribuicoes: [{ pacienteId: "p1", funcaoId: "f1", pessoaId: "a", percentBp: 300 }] });
    expect(apurar(e).every((n) => n.funcaoId === "f1")).toBe(true);
  });

  it("função com percentual zero não gera lançamento", () => {
    const e = entrada({ atribuicoes: [{ pacienteId: "p1", funcaoId: "f1", pessoaId: "a", percentBp: 0 }] });
    expect(apurar(e)).toEqual([]);
  });
});
