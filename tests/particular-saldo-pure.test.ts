import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoCheckout, avisoSaldo, saldo, saldoComparativo, saldoTitulo, situacaoSaldo } from "../lib/particular-saldo-pure.ts";

test("saldo = comprado - consumido e situação", () => {
  assert.equal(saldo(8, 5), 3);
  assert.equal(situacaoSaldo(3), "ok");
  assert.equal(situacaoSaldo(2), "acabando");
  assert.equal(situacaoSaldo(0), "zerado");
  assert.equal(situacaoSaldo(-1), "negativo");
});

test("avisos dizem a próxima ação", () => {
  assert.equal(avisoSaldo(5), null);
  assert.equal(avisoSaldo(1), "Saldo acabando (1 sessão): Renovar pacote");
  assert.equal(avisoSaldo(0), "Pacote zerado: Renovar pacote");
  assert.match(avisoSaldo(-2)!, /Renovar pacote/);
});

test("título, comparativo e aviso do checkout", () => {
  assert.equal(saldoTitulo(1), "Saldo: 1 sessão");
  assert.equal(saldoTitulo(-2), "Saldo: -2 sessões (além do pacote)");
  assert.equal(saldoComparativo(8, 5, 6), "comprou 8 · usou 5 · mês anterior 6");
  assert.equal(avisoCheckout(5), "Restam 5 sessões no pacote.");
  assert.match(avisoCheckout(2), /Avise a supervisão/);
  assert.match(avisoCheckout(0), /avise a supervisão/);
});
