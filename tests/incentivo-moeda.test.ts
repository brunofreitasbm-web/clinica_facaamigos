import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import { formatBRL, reaisParaCentavos } from "../lib/incentivo/moeda.ts";

describe("moeda do incentivo", () => {
  it("formata centavos em reais, com milhar e negativo", () => {
    expect(formatBRL(123_456)).toBe("R$ 1.234,56");
    expect(formatBRL(5)).toBe("R$ 0,05");
    expect(formatBRL(-1_200)).toBe("-R$ 12,00");
  });
  it("converte o numeric do banco em centavos inteiros", () => {
    expect(reaisParaCentavos("1690.00")).toBe(169_000);
    expect(reaisParaCentavos(0.1 + 0.2)).toBe(30);
  });
});
