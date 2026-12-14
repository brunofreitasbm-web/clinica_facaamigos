import { test } from "node:test";
import assert from "node:assert/strict";
import { hashToken, novoToken, podeOferecer, resumoDoAceite, situacaoDoLink, venceEm } from "../lib/asaas/aceite-pure.ts";

const agora = new Date("2026-12-14T12:00:00Z");

test("token é único, o hash confere e o texto não é o hash", () => {
  const a = novoToken();
  const b = novoToken();
  assert.notEqual(a.token, b.token);
  assert.equal(hashToken(a.token), a.hash);
  assert.notEqual(a.token, a.hash);
  assert.ok(a.token.length >= 43);
});

test("link vence em 7 dias e vencido não aceita, mesmo marcado como enviado", () => {
  const vence = venceEm(agora).toISOString();
  assert.equal(vence, "2026-12-21T12:00:00.000Z");
  assert.equal(situacaoDoLink({ status: "enviado", expires_at: vence }, agora), "aberto");
  assert.equal(situacaoDoLink({ status: "enviado", expires_at: vence }, new Date("2026-12-21T12:00:00Z")), "expirado");
});

test("situações do link", () => {
  const e = "2027-01-01T00:00:00Z";
  assert.equal(situacaoDoLink(null, agora), "inexistente");
  assert.equal(situacaoDoLink({ status: "aceito", expires_at: e }, agora), "ja_aceito");
  assert.equal(situacaoDoLink({ status: "cancelado", expires_at: e }, agora), "cancelado");
});

test("desligado ou não liberado pelo Asaas não oferece", () => {
  const liberado = { aceite_recorrente_ativo: true, formas_liberadas: ["cartao_recorrente" as const] };
  assert.equal(podeOferecer("cartao_recorrente", liberado), true);
  assert.equal(podeOferecer("pix_automatico", liberado), false);
  assert.equal(podeOferecer("cartao_recorrente", { ...liberado, aceite_recorrente_ativo: false }), false);
});

test("resumo traz valor, dia, forma e como cancelar", () => {
  const t = resumoDoAceite({ responsavel: "Maria", crianca: "João", forma: "pix_automatico", valor: 1690, diaDoMes: 10 });
  assert.match(t, /1\.690,00/);
  assert.match(t, /PIX Automático/);
  assert.match(t, /todo dia 10/);
  assert.match(t, /cancelar/);
});
