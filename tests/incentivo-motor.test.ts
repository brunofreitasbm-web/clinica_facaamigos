import { describe, it } from "node:test";
import { expect } from "./helpers/expect.ts";
import {
  ajusteDeCompensacao,
  dentroDaJanela,
  dividirParcelas,
  metaDePresenca,
  semAcumulo,
  valorTotal,
} from "../lib/incentivo/motor.ts";

describe("valorTotal", () => {
  it("aplica o percentual (em pontos-base) sobre o valor recebido, em centavos", () => {
    expect(valorTotal(100_000, 300)).toBe(3_000);
    expect(valorTotal(100_000, 0)).toBe(0);
  });
  it("arredonda para o centavo mais próximo", () => {
    expect(valorTotal(33_333, 250)).toBe(833); // 833,325
    expect(valorTotal(10_001, 250)).toBe(250); // 250,025
  });
  it("recusa valor ou percentual negativo", () => {
    expect(() => valorTotal(-1, 100)).toThrow();
    expect(() => valorTotal(100, -1)).toThrow();
  });
});

describe("dividirParcelas", () => {
  it("divide pelo peso da primeira parcela e a segunda leva o resto", () => {
    expect(dividirParcelas(3_000, 5_000)).toEqual([1_500, 1_500]);
    expect(dividirParcelas(1_001, 5_000)).toEqual([501, 500]);
    expect(dividirParcelas(1_001, 3_333)).toEqual([334, 667]);
  });
  it("a soma das parcelas é sempre o total", () => {
    for (const total of [0, 1, 7, 999, 12_345]) {
      for (const peso of [0, 1, 2_500, 5_000, 9_999, 10_000]) {
        const [a, b] = dividirParcelas(total, peso);
        expect(a + b).toBe(total);
      }
    }
  });
  it("recusa peso fora de 0 a 10000", () => {
    expect(() => dividirParcelas(100, -1)).toThrow();
    expect(() => dividirParcelas(100, 10_001)).toThrow();
  });
});

describe("metaDePresenca", () => {
  it("atinge quando as realizadas alcançam a meta sobre as sessões do pacote", () => {
    expect(metaDePresenca({ realizadas: 6, contratadas: 8, justificadas: 0, metaBp: 7_500 })).toMatchObject({
      exigidas: 6,
      atingida: true,
    });
    expect(metaDePresenca({ realizadas: 5, contratadas: 8, justificadas: 0, metaBp: 7_500 }).atingida).toBe(false);
  });
  it("arredonda as sessões exigidas para cima", () => {
    // 75% de 10 = 7,5 → 8
    const r = metaDePresenca({ realizadas: 7, contratadas: 10, justificadas: 0, metaBp: 7_500 });
    expect(r.exigidas).toBe(8);
    expect(r.atingida).toBe(false);
  });
  it("falta justificada não penaliza: sai do divisor", () => {
    // 8 contratadas, 2 justificadas → base 6; 75% = 4,5 → 5
    const r = metaDePresenca({ realizadas: 5, contratadas: 8, justificadas: 2, metaBp: 7_500 });
    expect(r.exigidas).toBe(5);
    expect(r.atingida).toBe(true);
  });
  it("sem sessão realizada nunca atinge, mesmo com tudo justificado", () => {
    expect(metaDePresenca({ realizadas: 0, contratadas: 4, justificadas: 4, metaBp: 7_500 }).atingida).toBe(false);
  });
  it("meta zero atinge com ao menos uma sessão", () => {
    expect(metaDePresenca({ realizadas: 1, contratadas: 4, justificadas: 0, metaBp: 0 }).atingida).toBe(true);
  });
});

describe("semAcumulo", () => {
  const base = { pacienteId: "p1" };
  it("a mesma pessoa em duas funções no mesmo paciente recebe só a maior", () => {
    const r = semAcumulo([
      { ...base, funcaoId: "a", pessoaId: "x", percentBp: 200 },
      { ...base, funcaoId: "b", pessoaId: "x", percentBp: 300 },
      { ...base, funcaoId: "c", pessoaId: "y", percentBp: 100 },
    ]);
    expect(r.map((a) => a.funcaoId).sort()).toEqual(["b", "c"]);
  });
  it("em empate, fica a função de menor id (resultado estável)", () => {
    const r = semAcumulo([
      { ...base, funcaoId: "b", pessoaId: "x", percentBp: 200 },
      { ...base, funcaoId: "a", pessoaId: "x", percentBp: 200 },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0].funcaoId).toBe("a");
  });
  it("pacientes diferentes não se misturam", () => {
    const r = semAcumulo([
      { pacienteId: "p1", funcaoId: "a", pessoaId: "x", percentBp: 200 },
      { pacienteId: "p2", funcaoId: "a", pessoaId: "x", percentBp: 200 },
    ]);
    expect(r).toHaveLength(2);
  });
});

describe("dentroDaJanela", () => {
  const campanha = { inicio: "2026-01-10", fim: "2026-04-09" };
  it("conta pagamento dentro da campanha e depois da marcação do paciente", () => {
    expect(dentroDaJanela({ pagoEm: "2026-02-01", marcadoDesde: "2026-01-20", ...campanha })).toBe(true);
  });
  it("não conta pagamento anterior à marcação", () => {
    expect(dentroDaJanela({ pagoEm: "2026-01-15", marcadoDesde: "2026-01-20", ...campanha })).toBe(false);
  });
  it("não conta pagamento antes do início nem depois do fim da campanha", () => {
    expect(dentroDaJanela({ pagoEm: "2026-01-09", marcadoDesde: "2025-12-01", ...campanha })).toBe(false);
    expect(dentroDaJanela({ pagoEm: "2026-04-10", marcadoDesde: "2025-12-01", ...campanha })).toBe(false);
  });
  it("os limites valem (primeiro e último dia)", () => {
    expect(dentroDaJanela({ pagoEm: "2026-01-10", marcadoDesde: "2026-01-01", ...campanha })).toBe(true);
    expect(dentroDaJanela({ pagoEm: "2026-04-09", marcadoDesde: "2026-01-01", ...campanha })).toBe(true);
  });
  it("marcação encerrada: pagamento depois do encerramento não conta", () => {
    expect(
      dentroDaJanela({ pagoEm: "2026-03-01", marcadoDesde: "2026-01-10", marcadoAte: "2026-02-15", ...campanha }),
    ).toBe(false);
  });
});

describe("ajusteDeCompensacao", () => {
  it("devolve o que foi gerado quando a mensalidade deixa de valer", () => {
    expect(ajusteDeCompensacao({ jaGerado: 1_500, devido: 0 })).toBe(-1_500);
  });
  it("nada a ajustar quando já está certo", () => {
    expect(ajusteDeCompensacao({ jaGerado: 1_500, devido: 1_500 })).toBe(0);
    expect(ajusteDeCompensacao({ jaGerado: 0, devido: 0 })).toBe(0);
  });
  it("acrescenta quando o devido sobe", () => {
    expect(ajusteDeCompensacao({ jaGerado: 1_000, devido: 1_200 })).toBe(200);
  });
});
