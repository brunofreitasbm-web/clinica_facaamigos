import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import { competenciaAberta, formatarPercentual, lerPercentual, mesDe, somarMeses } from "../lib/incentivo/formularios.ts";

describe("lerPercentual", () => {
  it("lê percentual com vírgula, ponto ou sinal de %", () => {
    expect(lerPercentual("2,5")).toBe(250);
    expect(lerPercentual("2.5")).toBe(250);
    expect(lerPercentual(" 75% ")).toBe(7_500);
    expect(lerPercentual("0")).toBe(0);
    expect(lerPercentual("100")).toBe(10_000);
    expect(lerPercentual("0,01")).toBe(1);
  });
  it("recusa vazio, texto, negativo, acima de 100 e mais de duas casas", () => {
    for (const ruim of ["", "abc", "-1", "100,01", "101", "1,234", "1,2,3"]) {
      expect(lerPercentual(ruim)).toBeNull();
    }
  });
});

describe("formatarPercentual", () => {
  it("mostra em português, sem zeros inúteis", () => {
    expect(formatarPercentual(250)).toBe("2,5%");
    expect(formatarPercentual(7_500)).toBe("75%");
    expect(formatarPercentual(1)).toBe("0,01%");
    expect(formatarPercentual(0)).toBe("0%");
  });
});

describe("competências", () => {
  it("mesDe e somarMeses trabalham com o primeiro dia do mês", () => {
    expect(mesDe("2026-02-17")).toBe("2026-02-01");
    expect(somarMeses("2026-12-01", 1)).toBe("2027-01-01");
    expect(somarMeses("2026-01-01", -1)).toBe("2025-12-01");
  });
  it("a competência aberta é o primeiro mês depois do último fechado, nunca antes de hoje", () => {
    expect(competenciaAberta("2026-03-10", [])).toBe("2026-03-01");
    expect(competenciaAberta("2026-03-10", ["2026-02-01"])).toBe("2026-03-01");
    expect(competenciaAberta("2026-03-10", ["2026-03-01"])).toBe("2026-04-01");
    expect(competenciaAberta("2026-03-10", ["2026-03-01", "2026-04-01"])).toBe("2026-05-01");
  });
});
