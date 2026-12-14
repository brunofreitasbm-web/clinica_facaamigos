import { test } from "node:test";
import assert from "node:assert/strict";
import { emailEducacao, passoDevido } from "../lib/asaas/educacao-pure.ts";

test("sequência: um e-mail por vez, em ordem, no ritmo 0, 2 e 7 dias", () => {
  assert.equal(passoDevido("2026-12-14", "2026-12-14", []), "como_pagar");
  assert.equal(passoDevido("2026-12-14", "2026-12-15", ["como_pagar"]), null);
  assert.equal(passoDevido("2026-12-14", "2026-12-16", ["como_pagar"]), "onde_ver");
  assert.equal(passoDevido("2026-12-14", "2026-12-20", ["como_pagar", "onde_ver"]), null);
  assert.equal(passoDevido("2026-12-14", "2026-12-21", ["como_pagar", "onde_ver"]), "seguranca");
  assert.equal(passoDevido("2026-12-14", "2026-12-30", ["como_pagar", "onde_ver", "seguranca"]), null);
});

test("não pula passo atrasado e ignora quem paga há mais de 30 dias", () => {
  assert.equal(passoDevido("2026-12-01", "2026-12-14", []), "como_pagar");
  assert.equal(passoDevido("2026-10-01", "2026-12-14", []), null);
});

test("e-mail traz nome, link do portal e multa/juros só se existirem", () => {
  const base = { responsavel: "Maria Souza", crianca: "João Lima", portalUrl: "https://app/familia", multaPct: 2, jurosMesPct: 1 };
  const e = emailEducacao("como_pagar", base);
  assert.match(e.subject, /João/);
  assert.match(e.contentHtml, /multa de 2% e juros de 1% ao mês/);
  assert.equal(e.botao.url, "https://app/familia#pagamentos");
  assert.doesNotMatch(emailEducacao("como_pagar", { ...base, multaPct: 0, jurosMesPct: 0 }).contentHtml, /multa|juros/);
  assert.match(emailEducacao("seguranca", base).text, /Nunca pedimos senha/);
});
