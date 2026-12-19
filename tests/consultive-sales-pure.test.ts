// tests/consultive-sales-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONSULTIVE_SALES_RULE,
  ESCALATION_PARTICULAR_SUPERVISOR,
  FOLLOWUP_1_INTENT,
  FOLLOWUP_2_INTENT,
  FOLLOWUP_FALLBACK,
  SALES_OPEN_INTENTS,
  buildFollowUpInstruction,
  nextFollowUp,
} from "../lib/consultive-sales-pure.ts";

const H = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-19T15:00:00.000Z");
const base = { lastInboundAtMs: NOW - 4 * H, lastSender: "bot", lastBotIntent: "part_valores", nowMs: NOW, localHour: 12 };

test("1º toque: 3h de silêncio depois de uma etapa do particular", () => {
  for (const intent of SALES_OPEN_INTENTS) assert.equal(nextFollowUp({ ...base, lastBotIntent: intent }), 1, intent);
  assert.equal(nextFollowUp({ ...base, lastInboundAtMs: NOW - 2.9 * H }), null);
});

test("2º toque só depois do 1º e com 21h de silêncio", () => {
  assert.equal(nextFollowUp({ ...base, lastBotIntent: FOLLOWUP_1_INTENT, lastInboundAtMs: NOW - 20 * H }), null);
  assert.equal(nextFollowUp({ ...base, lastBotIntent: FOLLOWUP_1_INTENT, lastInboundAtMs: NOW - 21 * H }), 2);
});

test("depois do 2º toque, nunca mais", () => {
  assert.equal(nextFollowUp({ ...base, lastBotIntent: FOLLOWUP_2_INTENT, lastInboundAtMs: NOW - 22 * H }), null);
});

test("janela de 24h quase fechando: não manda", () => {
  assert.equal(nextFollowUp({ ...base, lastBotIntent: FOLLOWUP_1_INTENT, lastInboundAtMs: NOW - 23 * H }), null);
});

test("só em horário comercial (8h às 19h59)", () => {
  assert.equal(nextFollowUp({ ...base, localHour: 7 }), null);
  assert.equal(nextFollowUp({ ...base, localHour: 8 }), 1);
  assert.equal(nextFollowUp({ ...base, localHour: 19 }), 1);
  assert.equal(nextFollowUp({ ...base, localHour: 20 }), null);
});

test("família respondeu, equipe escreveu ou etapa fora do particular: não manda", () => {
  assert.equal(nextFollowUp({ ...base, lastSender: "user" }), null);
  assert.equal(nextFollowUp({ ...base, lastSender: "agent" }), null);
  for (const intent of ["faq_planos", "escalado_particular_agendar", "particular_agendar", "faq_outro", "menu_inicial"]) {
    assert.equal(nextFollowUp({ ...base, lastBotIntent: intent }), null, intent);
  }
  assert.equal(nextFollowUp({ ...base, lastInboundAtMs: null }), null);
});

test("regra 20 fecha em avaliação ou supervisão, sem AGENDAR e sem inventar condição", () => {
  assert.match(CONSULTIVE_SALES_RULE, /^20\. /);
  assert.match(CONSULTIVE_SALES_RULE, /"motivo": "particular_agendar"/);
  assert.match(CONSULTIVE_SALES_RULE, new RegExp(`"motivo": "${ESCALATION_PARTICULAR_SUPERVISOR}"`));
  assert.match(CONSULTIVE_SALES_RULE, /NÃO mande responder AGENDAR/);
  assert.match(CONSULTIVE_SALES_RULE, /Nunca ofereça desconto, brinde, condição ou prazo que não estejam na base/);
  assert.match(CONSULTIVE_SALES_RULE, /No máximo 3 perguntas/);
  assert.match(CONSULTIVE_SALES_RULE, /"intent": "venda_particular"/);
});

test("instrução do follow-up: 1º retoma o caso, 2º oferece a supervisão; sempre JSON e sem inventar", () => {
  const one = buildFollowUpInstruction(1, "PERSONA");
  const two = buildFollowUpInstruction(2, "PERSONA", "COMO TRATAR");
  assert.match(one, /PRIMEIRO toque/);
  assert.match(two, /SEGUNDO e ÚLTIMO toque/);
  assert.match(two, /supervisão clínica/);
  assert.match(two, /COMO TRATAR/);
  for (const s of [one, two]) {
    assert.match(s, /PERSONA/);
    assert.match(s, /\{"resposta": /);
    assert.match(s, /não invente valor, desconto, vaga, prazo/);
  }
});

test("textos de reserva: curtos, uma pergunta e um 💙", () => {
  for (const t of Object.values(FOLLOWUP_FALLBACK)) {
    assert.equal((t.match(/\?/g) ?? []).length <= 2, true);
    assert.equal((t.match(/💙/g) ?? []).length, 1);
    assert.ok(t.length < 260);
  }
});
