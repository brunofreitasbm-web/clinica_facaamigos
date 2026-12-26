import { test } from "node:test";
import assert from "node:assert/strict";
import { faqHistoryReply, plainTextReply } from "../lib/ai-history-pure.ts";

test("faqHistoryReply: mapeia intent gravado para o formato do prompt", () => {
  assert.equal(JSON.parse(faqHistoryReply("oi", "faq_valores")).intent, "valores");
  assert.equal(JSON.parse(faqHistoryReply("oi", "menu_inicial")).intent, "outro");
  assert.equal(JSON.parse(faqHistoryReply("oi", null)).escalar, false);
  const e = JSON.parse(faqHistoryReply('com "aspas"\ne linha', "escalado_lista_espera"));
  assert.deepEqual([e.resposta, e.escalar, e.motivo, e.intent], ['com "aspas"\ne linha', true, "lista_espera", "lista_espera"]);
});

test("plainTextReply: aceita texto corrido e recusa JSON quebrado", () => {
  assert.equal(plainTextReply("  Atendemos sim 💙 "), "Atendemos sim 💙");
  for (const bad of ['{"resposta": "cor', "[1", '```json\n{', '"oi"', 'Segue: "resposta": "x"', "", " 💙 "]) assert.equal(plainTextReply(bad), null);
});
