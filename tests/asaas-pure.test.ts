import { test } from "node:test";
import assert from "node:assert/strict";
import { novaDataValida, corpoCobranca, escolherPagador, metodoPago, podeMudar, statusDaCobranca, statusDoEvento, vencimentoValido } from "../lib/asaas/pure.ts";

test("eventos do webhook viram status da fatura", () => {
  assert.equal(statusDoEvento("PAYMENT_RECEIVED"), "pago");
  assert.equal(statusDoEvento("PAYMENT_OVERDUE"), "atrasado");
  assert.equal(statusDoEvento("PAYMENT_DELETED"), "cancelado");
  assert.equal(statusDoEvento("PAYMENT_CREATED"), null);
  assert.equal(statusDaCobranca("RECEIVED_IN_CASH"), "pago");
  assert.equal(statusDaCobranca("AWAITING_RISK_ANALYSIS"), null);
});

test("fatura paga não volta para atrasada nem repete", () => {
  assert.equal(podeMudar("pago", "atrasado"), false);
  assert.equal(podeMudar("pago", "pago"), false);
  assert.equal(podeMudar("pendente", "pago"), true);
  assert.equal(podeMudar("atrasado", "pago"), true);
  assert.equal(podeMudar("pago", "cancelado"), false);
});

test("método de pagamento", () => {
  assert.equal(metodoPago("PIX"), "pix");
  assert.equal(metodoPago("UNDEFINED"), null);
});

test("pagador: financeiro com CPF > outro responsável > paciente > ninguém", () => {
  const pac = { full_name: "Ana", cpf: "111.222.333-44" };
  const g = (n: string, cpf: string | null, fin: boolean) => ({ full_name: n, cpf, email: " a@b.c ", phone: "(91) 99999-0000", is_financial: fin });
  assert.equal(escolherPagador(pac, [g("Mãe", "52998224725", false), g("Pai", "11144477735", true)])?.nome, "Pai");
  assert.equal(escolherPagador(pac, [g("Mãe", "52998224725", false)])?.email, "a@b.c");
  assert.equal(escolherPagador(pac, [g("Sem CPF", null, true)])?.nome, "Ana");
  assert.equal(escolherPagador({ full_name: "Ana", cpf: null }, []), null);
});

test("vencimento passado sai para hoje", () => {
  assert.equal(vencimentoValido("2026-12-01", "2026-12-14"), "2026-12-14");
  assert.equal(vencimentoValido("2026-12-20", "2026-12-14"), "2026-12-20");
});

test("corpo da cobrança liga a fatura pelo externalReference e omite multa zerada", () => {
  const c = corpoCobranca({ customer: "cus_1", invoiceId: "inv1", valor: 190, vencimento: "2026-12-20", descricao: "x", multaPct: 0, jurosMesPct: 1 });
  assert.equal(c.externalReference, "inv1");
  assert.equal("fine" in c, false);
  assert.deepEqual((c as { interest?: unknown }).interest, { value: 1 });
});

test("corpo da cobrança leva o desconto de pontualidade em % até N dias antes do vencimento", () => {
  const base = { customer: "cus_1", invoiceId: "inv1", valor: 800, vencimento: "2026-12-10", descricao: "x", multaPct: 0, jurosMesPct: 0 };
  assert.deepEqual((corpoCobranca({ ...base, desconto: { pct: 5, diasAntes: 5 } }) as { discount?: unknown }).discount, {
    value: 5,
    dueDateLimitDays: 5,
    type: "PERCENTAGE",
  });
  assert.equal("discount" in corpoCobranca({ ...base, desconto: null }), false);
});

test("nova data: hoje até 90 dias, formato válido", () => {
  assert.equal(novaDataValida("2026-12-14", "2026-12-14").ok, true);
  assert.equal(novaDataValida("2027-03-14", "2026-12-14").ok, true);
  assert.equal(novaDataValida("2027-03-15", "2026-12-14").ok, false);
  assert.equal(novaDataValida("2026-12-13", "2026-12-14").ok, false);
  assert.equal(novaDataValida("14/12/2026", "2026-12-14").ok, false);
  assert.equal(novaDataValida("2026-02-31", "2026-12-14").ok, false);
});
