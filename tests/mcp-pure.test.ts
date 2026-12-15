import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidMcpToken } from "../lib/mcp/auth.ts";
import { CHARACTER_LIMIT, ageLabel, limitText, nameMatches, waitLabel, addDaysYmd, appointmentStatusLabel } from "../lib/mcp/format.ts";

const TOKEN = "a".repeat(40);

test("token: só aceita o idêntico e falha fechada sem config ou token curto", () => {
  assert.equal(isValidMcpToken(TOKEN, TOKEN), true);
  assert.equal(isValidMcpToken(TOKEN + "x", TOKEN), false);
  assert.equal(isValidMcpToken("", TOKEN), false);
  assert.equal(isValidMcpToken(TOKEN, undefined), false);
  assert.equal(isValidMcpToken("curto", "curto"), false); // segredo configurado curto demais
});

test("nameMatches ignora acento e caixa e exige todas as palavras", () => {
  assert.equal(nameMatches("João Pedro da Silva", "joao silva"), true);
  assert.equal(nameMatches("João Pedro da Silva", "maria"), false);
  assert.equal(nameMatches("João", ""), false);
});

test("waitLabel legível", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  assert.equal(waitLabel("2026-12-15T11:40:00Z", now), "20 min");
  assert.equal(waitLabel("2026-12-15T07:00:00Z", now), "5 h 0 min");
  assert.equal(waitLabel("2026-12-12T08:00:00Z", now), "3 dias e 4 h");
  assert.equal(waitLabel(null, now), "—");
});

test("ageLabel e datas", () => {
  assert.equal(ageLabel("2022-10-15", new Date("2026-12-15T12:00:00Z")), "4 anos e 2 meses");
  assert.equal(addDaysYmd("2026-12-31", 1), "2027-01-01");
});

test("limitText corta em fim de linha e avisa", () => {
  const big = Array.from({ length: 3000 }, (_, i) => `linha ${i} ${"x".repeat(20)}`).join("\n");
  const out = limitText(big);
  assert.ok(out.length <= CHARACTER_LIMIT);
  assert.match(out, /resposta cortada/);
  assert.equal(limitText("curto"), "curto");
});

test("status de sessão em português", () => {
  assert.equal(appointmentStatusLabel("falta_familia"), "falta da família");
  assert.equal(appointmentStatusLabel("novo_status"), "novo status");
});
