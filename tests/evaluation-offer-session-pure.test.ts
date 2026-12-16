import { test } from "node:test";
import assert from "node:assert/strict";
import { isPhoneFreeForOffer, STALE_SESSION_MS } from "../lib/evaluation-offer-session-pure.ts";

const now = Date.parse("2026-10-30T11:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

test("sem sessão, idle e fluxo da própria oferta: livre", () => {
  assert.equal(isPhoneFreeForOffer(null, "eval_offer", now), true);
  assert.equal(isPhoneFreeForOffer({ current_step: "idle", flow: null, updated_at: ago(0) }, "eval_offer", now), true);
  assert.equal(isPhoneFreeForOffer({ current_step: "x", flow: "eval_offer", updated_at: ago(0) }, "eval_offer", now), true);
});

test("outro fluxo recente: ocupado; parado há mais de 24h: livre", () => {
  const s = (age: number) => ({ current_step: "awaiting_slot_selection", flow: null, updated_at: ago(age) });
  assert.equal(isPhoneFreeForOffer(s(20 * 3600_000), "eval_offer", now), false);
  assert.equal(isPhoneFreeForOffer(s(STALE_SESSION_MS + 1), "eval_offer", now), true);
});

test("cadastro da MESMA criança parado na sessão não bloqueia a oferta (Davi Átila, 10/11)", () => {
  const stuck = {
    current_step: "awaiting_child_birth_date",
    flow: null,
    updated_at: ago(6 * 3600_000),
    collected_data: { child_name: "Davi Átila do Vale Brandão" },
  };
  assert.equal(isPhoneFreeForOffer(stuck, "eval_offer", now, "Davi Átila do Vale Brandão"), true);
});

test("sessão de OUTRA criança no mesmo telefone continua bloqueando", () => {
  const other = {
    current_step: "awaiting_child_birth_date",
    flow: null,
    updated_at: ago(6 * 3600_000),
    collected_data: { child_name: "Heitor Átila do Vale Brandão" },
  };
  assert.equal(isPhoneFreeForOffer(other, "eval_offer", now, "Davi Átila do Vale Brandão"), false);
  assert.equal(isPhoneFreeForOffer(other, "eval_offer", now), false);
});

test("esperando a autorização do plano não bloqueia a oferta, mesmo com nome diferente (Samuel, 07/12)", () => {
  const waiting = { current_step: "pending_supervisor", flow: null, updated_at: ago(3600_000), collected_data: { child_name: "Samuel Carlos" } };
  assert.equal(isPhoneFreeForOffer(waiting, "eval_offer", now, "Natalia Noronha"), true);
});

test("sem updated_at válido: ocupado (não arrisca atropelar conversa)", () => {
  assert.equal(isPhoneFreeForOffer({ current_step: "awaiting_laudo", flow: null, updated_at: null }, "eval_offer", now), false);
});

import { isEvaluationAlreadyDone } from "../lib/evaluation-offer-session-pure.ts";

test("criança já avaliada não recebe nova oferta de 1ª avaliação (Davi Átila, 11/11)", () => {
  assert.equal(isEvaluationAlreadyDone({ evaluated_at: "2026-11-11T18:40:00Z" }, []), true);
  assert.equal(isEvaluationAlreadyDone({ evaluated_at: null }, ["realizada"]), true);
  assert.equal(isEvaluationAlreadyDone({ evaluated_at: null }, ["agendada"]), true);
  assert.equal(isEvaluationAlreadyDone({ evaluated_at: null }, ["confirmada"]), true);
});

test("sem avaliação feita ou marcada (cancelada, falta, remarcada ou nada): oferta liberada", () => {
  assert.equal(isEvaluationAlreadyDone({ evaluated_at: null }, []), false);
  assert.equal(isEvaluationAlreadyDone(null, ["cancelada_familia", "cancelada_clinica", "cancelada_terapeuta", "remarcada", "falta_familia"]), false);
});

test("isOfferStalled: oferta aguardando a família com sessão ociosa ou de outro fluxo está parada", async () => {
  const { isOfferStalled } = await import("../lib/evaluation-offer-session-pure.ts");
  assert.equal(isOfferStalled("aguardando_escolha", "idle"), true);
  assert.equal(isOfferStalled("aguardando_escolha", null), true);
  assert.equal(isOfferStalled("aguardando_interesse", "faq"), true);
  assert.equal(isOfferStalled("aguardando_escolha", "eval_offer"), false);
  assert.equal(isOfferStalled("aguardando_supervisor", "idle"), false);
  assert.equal(isOfferStalled("expirado", "idle"), false);
  assert.equal(isOfferStalled(undefined, null), false);
});
