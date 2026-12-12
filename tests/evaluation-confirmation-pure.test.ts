// tests/evaluation-confirmation-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEvaluationConfirmationMessage,
  buildEvaluationRescheduleMessage,
  formatEvaluationDateShort,
} from "../lib/evaluation-confirmation-pure.ts";

test("data curta com dia da semana e horário", () => {
  assert.equal(formatEvaluationDateShort("2026-10-30", "14:30"), "sex, 30/10 às 14h30");
  assert.equal(formatEvaluationDateShort("2026-11-02", "09:00"), "seg, 02/11 às 09h00");
});

test("confirmação traz data e orientações numa mensagem só", () => {
  const msg = buildEvaluationConfirmationMessage({
    guardianFirstName: "Ana",
    patientName: "Lucas",
    formattedDate: "sex, 30/10 às 14h30",
  });
  assert.match(msg, /^Olá, Ana! 💙/);
  assert.match(msg, /✅ Agendamento confirmado!/);
  assert.match(msg, /avaliação de Lucas será em sex, 30\/10 às 14h30\./);
  assert.doesNotMatch(msg, /Dra\. Bia|com Dra/);
  assert.match(msg, /Chegue 15 minutos antes/);
  assert.match(msg, /FaçaAmigos - Centro de Terapia Comportamental$/);
});

test("remarcação avisa que a data mudou", () => {
  const msg = buildEvaluationRescheduleMessage({
    guardianFirstName: "Ana",
    patientName: "Lucas",
    formattedDate: "sex, 30/10 às 14h30",
  });
  assert.match(msg, /alterada/);
  assert.doesNotMatch(msg, /confirmado/);
});

import { isDuplicateEvaluationNotice, isEvaluationSessionPast } from "../lib/evaluation-confirmation-pure.ts";

test("sessão já iniciada não recebe confirmação", () => {
  const now = new Date("2026-11-06T13:34:00Z");
  assert.equal(isEvaluationSessionPast(new Date("2026-11-06T12:40:00Z"), now), true);
  assert.equal(isEvaluationSessionPast(new Date("2026-11-06T15:00:00Z"), now), false);
});

test("mesmo texto para o mesmo agendamento é duplicado; falho ou texto diferente não", () => {
  assert.equal(isDuplicateEvaluationNotice([{ body: "A", delivery_status: "sent" }], "A"), true);
  assert.equal(isDuplicateEvaluationNotice([{ body: "A", delivery_status: "failed" }], "A"), false);
  assert.equal(isDuplicateEvaluationNotice([{ body: "A", delivery_status: "sent" }], "B"), false);
});
