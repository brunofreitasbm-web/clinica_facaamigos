import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import { podeReceberIncentivo } from "../lib/incentivo/acesso-pure.ts";

describe("quem pode receber incentivo", () => {
  it("só supervisor e terapeuta", () => {
    expect(podeReceberIncentivo("supervisor")).toBe(true);
    expect(podeReceberIncentivo("terapeuta")).toBe(true);
    for (const papel of ["gestor", "recepcao", "faturamento", "responsavel", null, undefined]) {
      expect(podeReceberIncentivo(papel)).toBe(false);
    }
  });
});
