import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dataDoMes, descontoTexto, descontoVigente, diasAntesDoVencimento, regraEfetiva, regraValida, valorComDesconto, valorNaData,
} from "../lib/particular-desconto-pure.ts";
import { comportamento, formaDisponivel } from "../lib/particular-pagamento-pure.ts";

test("data do mês respeita mês curto", () => {
  assert.equal(dataDoMes("2027-02-01", 10), "2027-02-10");
  assert.equal(dataDoMes("2027-02-01", 31), "2027-02-28");
});

test("regra válida exige % e dia limite até o vencimento", () => {
  assert.deepEqual(regraValida(5, 5, 10), { pct: 5, ateDia: 5 });
  assert.equal(regraValida(0, 5, 10), null);
  assert.equal(regraValida(100, 5, 10), null);
  assert.equal(regraValida(5, 11, 10), null);
  assert.equal(regraValida(null, 5, 10), null);
});

test("contrato sobrescreve o padrão; nulo usa o padrão", () => {
  const padrao = { desconto_pct: 5, desconto_ate_dia: 5 };
  assert.deepEqual(regraEfetiva({ desconto_pct: null, desconto_ate_dia: null }, padrao, 10), { pct: 5, ateDia: 5 });
  assert.deepEqual(regraEfetiva({ desconto_pct: 10, desconto_ate_dia: 3 }, padrao, 10), { pct: 10, ateDia: 3 });
});

test("valor com desconto até o limite (inclusive) e cheio depois", () => {
  assert.equal(valorComDesconto(800, 5), 760);
  assert.equal(descontoVigente("2026-12-05", "2026-12-05"), true);
  assert.equal(descontoVigente("2026-12-06", "2026-12-05"), false);
  assert.equal(valorNaData(800, 5, "2026-12-05", "2026-12-05"), 760);
  assert.equal(valorNaData(800, 5, "2026-12-05", "2026-12-08"), 800);
  assert.equal(valorNaData(800, null, null, "2026-12-01"), 800);
});

test("dias para o Asaas e texto", () => {
  assert.equal(diasAntesDoVencimento("2026-12-05", "2026-12-10"), 5);
  assert.equal(descontoTexto(5, "2026-12-05"), "5% de desconto até 05/12");
});

test("forma de pagamento define boleto e momento do crédito", () => {
  assert.equal(comportamento("asaas_boleto_pix").creditaAoGerar, true);
  assert.equal(comportamento("cartao_clinica").emiteBoletoAsaas, false);
  assert.equal(comportamento("cartao_clinica").metodoBaixa, "cartao_clinica");
  assert.equal(comportamento("direto").metodoBaixa, "manual");
  assert.equal(comportamento(null).emiteBoletoAsaas, true);
  assert.equal(formaDisponivel("link_recorrente", false), false);
  assert.equal(formaDisponivel("link_recorrente", true), true);
});
