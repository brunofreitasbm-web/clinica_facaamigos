// tests/nps-anamnese-dispatch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnamneseNpsPayload } from "../lib/nps-dispatch-pure.ts";

test("buildAnamneseNpsPayload: formata mensagem e variáveis de NPS com nomes do responsável e paciente", () => {
  const payload = buildAnamneseNpsPayload("Maria da Silva", "Lucas Silva", "https://app.clinica.test");

  assert.equal(payload.guardianFirstName, "Maria");
  assert.equal(payload.patientFirstName, "Lucas");
  assert.equal(payload.surveyUrl, "https://app.clinica.test/familia");
  assert.equal(
    payload.messageText,
    "Olá, Maria! Esta pesquisa vai direto para a direção do FaçaAmigos. Conte como tem sido a experiência de Lucas com o espaço e a equipe: https://app.clinica.test/familia"
  );
});

test("buildAnamneseNpsPayload: tolera nomes nulos ou vazios com fallbacks amigáveis", () => {
  const payload = buildAnamneseNpsPayload(null, "", "https://app.clinica.test");

  assert.equal(payload.guardianFirstName, "Responsável");
  assert.equal(payload.patientFirstName, "Paciente");
  assert.equal(
    payload.messageText,
    "Olá, Responsável! Esta pesquisa vai direto para a direção do FaçaAmigos. Conte como tem sido a experiência de Paciente com o espaço e a equipe: https://app.clinica.test/familia"
  );
});
