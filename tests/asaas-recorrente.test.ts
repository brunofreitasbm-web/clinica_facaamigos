import { test } from "node:test";
import assert from "node:assert/strict";
import { corpoAssinatura, mesSeguinte, pagamentoDoMes, primeiroVencimento } from "../lib/asaas/recorrente-pure.ts";
import { valorAvulsoValido } from "../lib/asaas/avulso-pure.ts";
import { resumoDoAceite } from "../lib/asaas/aceite-pure.ts";

test("assinatura mensal pergunta ao cliente (cartão ou PIX Automático) e não leva desconto", () => {
  const c = corpoAssinatura({ customer: "cus_1", contractId: "c1", valor: 800, proximoVencimento: "2027-01-10", descricao: "Mensalidade" });
  assert.equal(c.billingType, "UNDEFINED");
  assert.equal(c.cycle, "MONTHLY");
  assert.equal(c.externalReference, "c1");
  assert.ok(!("discount" in c));
});

test("mês seguinte respeita meses curtos e a virada do ano", () => {
  assert.equal(mesSeguinte("2026-12-10"), "2027-01-10");
  assert.equal(mesSeguinte("2027-01-31"), "2027-02-28");
  assert.equal(mesSeguinte("2027-01-28", 31), "2027-02-28");
});

test("acha a cobrança da assinatura pelo mês do vencimento e ignora as removidas", () => {
  const lista = [
    { id: "p0", status: "DELETED", dueDate: "2027-01-10" },
    { id: "p1", status: "PENDING", dueDate: "2027-01-12" },
    { id: "p2", status: "PENDING", dueDate: "2027-02-10" },
  ];
  assert.equal(pagamentoDoMes(lista, "2027-01-10")?.id, "p1");
  assert.equal(pagamentoDoMes(lista, "2027-03-10"), null);
});

test("primeiro vencimento: fatura aberta sem boleto, senão mês seguinte, nunca no passado", () => {
  assert.equal(primeiroVencimento([{ due_date: "2027-01-10", temCobranca: false }], "2026-12-18", 10), "2027-01-10");
  assert.equal(primeiroVencimento([{ due_date: "2026-12-05", temCobranca: false }], "2026-12-18", 10), "2026-12-18");
  assert.equal(primeiroVencimento([{ due_date: "2026-12-10", temCobranca: true }], "2026-12-18", 10), "2027-01-10");
  assert.equal(primeiroVencimento([], "2026-12-18", 10), "2027-01-10");
});

test("valor avulso: formatos brasileiros, mínimo e máximo", () => {
  assert.deepEqual(valorAvulsoValido("150"), { ok: true, valor: 150 });
  assert.deepEqual(valorAvulsoValido("R$ 1.250,50"), { ok: true, valor: 1250.5 });
  assert.equal(valorAvulsoValido("abc").ok, false);
  assert.equal(valorAvulsoValido("4,99").ok, false);
  assert.equal(valorAvulsoValido("5001").ok, false);
});

test("resumo do aceite por assinatura diz que a forma é escolhida na próxima tela", () => {
  const t = resumoDoAceite({ responsavel: "", crianca: "Ana", forma: "assinatura", valor: 800, diaDoMes: 10 });
  assert.match(t, /todo dia 10/);
  assert.match(t, /PIX Automático/);
});
