import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import { aguardandoPresenca, comparativo, resumirMes, type LinhaResumo } from "../lib/incentivo/resumo.ts";

const l = (o: Partial<LinhaResumo>): LinhaResumo => ({
  charge_id: "c1", role_id: "r1", profile_id: "u1", installment: 1, kind: "normal",
  total_cents: 3_000, amount_cents: 1_500, competence: "2026-02-01", ...o,
});

describe("resumirMes", () => {
  it("soma por parcela e por pessoa só do mês pedido; ajuste negativo abate", () => {
    const linhas = [
      l({}),
      l({ installment: 2, amount_cents: 1_500 }),
      l({ charge_id: "c2", profile_id: "u2", amount_cents: 500 }),
      l({ charge_id: "c1", installment: 0, kind: "ajuste", amount_cents: -400, competence: "2026-03-01" }),
      l({ charge_id: "c9", amount_cents: 999, competence: "2026-01-01" }),
    ];
    const r = resumirMes(linhas, "2026-02-01");
    expect(r.totalCents).toBe(3_500);
    expect(r.primeiraCents).toBe(2_000);
    expect(r.segundaCents).toBe(1_500);
    expect(r.ajustesCents).toBe(0);
    expect(r.porPessoa).toEqual({ u1: 3_000, u2: 500 });
    expect(resumirMes(linhas, "2026-03-01").ajustesCents).toBe(-400);
  });
});

describe("aguardandoPresenca", () => {
  it("é o que falta da segunda parcela das mensalidades pagas sem meta cumprida", () => {
    const linhas = [
      l({}),
      l({ charge_id: "c2", amount_cents: 1_000, total_cents: 2_500 }),
      l({ charge_id: "c2", installment: 2, amount_cents: 1_500, total_cents: 2_500 }),
    ];
    const r = aguardandoPresenca(linhas);
    expect(r.totalCents).toBe(1_500);
    expect(r.porPessoa).toEqual({ u1: 1_500 });
  });
  it("mensalidade cancelada com ajuste não aguarda mais nada", () => {
    const linhas = [l({}), l({ installment: 0, kind: "ajuste", amount_cents: -1_500, total_cents: 3_000 })];
    expect(aguardandoPresenca(linhas).totalCents).toBe(0);
  });
});

describe("comparativo", () => {
  it("variação sobre o mês anterior, em percentual inteiro", () => {
    expect(comparativo(1_200, 1_000)).toEqual({ sentido: "alta", pontos: 20 });
    expect(comparativo(800, 1_000)).toEqual({ sentido: "queda", pontos: 20 });
    expect(comparativo(1_000, 1_000)).toEqual({ sentido: "igual", pontos: 0 });
  });
  it("sem mês anterior para comparar, não inventa percentual", () => {
    expect(comparativo(1_000, 0)).toEqual({ sentido: "sem_base", pontos: 0 });
  });
});
