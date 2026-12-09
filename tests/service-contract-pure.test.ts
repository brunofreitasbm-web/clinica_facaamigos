import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClauses, type ContractInput } from "../lib/service-contract-pure.ts";

const base: ContractInput = {
  clinic: { nome: "FaçaAmigos", razaoSocial: null, cnpj: null, endereco: null, cidade: null },
  patient: { nome: "Ana", cpf: null },
  payer: null,
  servico: { nome: "Plano Laço", oneOff: false, sessoes: 8, valor: 2300, diaVencimento: 10, inicio: "2026-12-01" },
};
const text = (i: ContractInput) => buildClauses(i).map((c) => c.paragraphs.join(" ")).join(" ");

test("pacote mensal: mensalidade, sessões e vencimento", () => {
  const t = text(base);
  assert.match(t, /8 sessões por mês/);
  assert.match(t, /todo dia 10/);
  assert.match(t, /01\/12\/2026/);
});

test("avaliação neuropsicológica: valor fechado, sem mensalidade, parcelamento em até 3x", () => {
  const t = text({ ...base, servico: { ...base.servico, nome: "Avaliação Neuropsicológica", oneOff: true, sessoes: 1, valor: 2500 } });
  assert.match(t, /valor fechado de R\$\s?2\.500,00/);
  assert.match(t, /até 3x/);
  assert.doesNotMatch(t, /mensalidade/);
});

test("sem cidade cadastrada o foro fica em branco, nunca inventado", () => {
  assert.match(text(base), /comarca de _+/);
});
