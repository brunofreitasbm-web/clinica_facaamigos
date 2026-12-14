import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoDevido, diasEntre, urgenciaDaFatura } from "../lib/asaas/regua-pure.ts";

const f = (due: string, status = "pendente") => ({ due_date: due, status });

test("diasEntre conta dias de calendário", () => {
  assert.equal(diasEntre("2026-12-14", "2026-12-17"), 3);
  assert.equal(diasEntre("2026-12-17", "2026-12-14"), -3);
  assert.equal(diasEntre("2026-12-31", "2027-01-02"), 2);
});

test("fatura nova (emitida) recebe o aviso de emissão uma vez", () => {
  assert.equal(avisoDevido(f("2026-12-24"), "2026-12-14", []), "emitida");
  assert.equal(avisoDevido(f("2026-12-24"), "2026-12-14", ["emitida"]), null);
});

test("lembrete só a partir de 3 dias antes e nunca repete", () => {
  assert.equal(avisoDevido(f("2026-12-20"), "2026-12-14", ["emitida"]), null);
  assert.equal(avisoDevido(f("2026-12-17"), "2026-12-14", ["emitida"]), "d-3");
  assert.equal(avisoDevido(f("2026-12-17"), "2026-12-14", ["emitida", "d-3"]), null);
});

test("vencida: aviso de atraso no dia seguinte e escalonamento com 7 dias", () => {
  assert.equal(avisoDevido(f("2026-12-13", "atrasado"), "2026-12-14", ["emitida", "d-3"]), "d+1");
  assert.equal(avisoDevido(f("2026-12-07", "atrasado"), "2026-12-14", ["emitida", "d-3", "d+1"]), "d+7_escalar");
  assert.equal(avisoDevido(f("2026-12-07", "atrasado"), "2026-12-14", ["emitida", "d-3", "d+1", "d+7_escalar"]), null);
});

test("sem acumular: em atraso longo manda só o aviso mais grave que falta, um por rodada", () => {
  assert.equal(avisoDevido(f("2026-11-01", "atrasado"), "2026-12-14", []), "d+7_escalar");
});

test("fatura paga ou cancelada nunca recebe aviso", () => {
  assert.equal(avisoDevido(f("2026-12-17", "pago"), "2026-12-14", []), null);
  assert.equal(avisoDevido(f("2026-12-17", "cancelado"), "2026-12-14", []), null);
});

test("urgência: atrasada > vence hoje > vence em breve", () => {
  assert.equal(urgenciaDaFatura(f("2026-12-10", "atrasado"), "2026-12-14").grupo, "atrasada");
  assert.equal(urgenciaDaFatura(f("2026-12-14"), "2026-12-14").grupo, "hoje");
  assert.equal(urgenciaDaFatura(f("2026-12-16"), "2026-12-14").grupo, "breve");
  assert.equal(urgenciaDaFatura(f("2027-01-30"), "2026-12-14").grupo, "futura");
  assert.ok(urgenciaDaFatura(f("2026-12-10", "atrasado"), "2026-12-14").peso < urgenciaDaFatura(f("2026-12-14"), "2026-12-14").peso);
});

test("mensagem: variáveis do template e nome sem sobrenome", async () => {
  const { variaveisAviso, textoAviso, primeiroNome } = await import("../lib/asaas/mensagem-pure.ts");
  assert.equal(primeiroNome("  Maria da Silva "), "Maria");
  const d = { responsavel: "Maria da Silva", crianca: "João Pedro Lima", valor: 350, vencimento: "2026-12-20", link: "https://x/y" };
  const v = variaveisAviso(d);
  assert.equal(v["1"], "Maria");
  assert.equal(v["2"], "João");
  assert.equal(v["4"], "20/12");
  assert.match(v["3"], /350,00/);
  assert.match(textoAviso("d+1", d), /venceu em 20\/12/);
  assert.match(textoAviso("emitida", d), /vence em 20\/12/);
});
