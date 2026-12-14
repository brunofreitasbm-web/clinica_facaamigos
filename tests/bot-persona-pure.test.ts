// tests/bot-persona-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAddressBlock, greetingForHour, normalizeGuardianKind, PERSONA_BLOCK } from "../lib/bot-persona-pure.ts";

test("normalizeGuardianKind reconhece as grafias de mãe", () => {
  for (const raw of ["mae", "mãe", " MÃE ", "Mae"]) assert.equal(normalizeGuardianKind(raw), "mae", raw);
});

test("normalizeGuardianKind reconhece pai", () => {
  assert.equal(normalizeGuardianKind("Pai"), "pai");
  assert.equal(normalizeGuardianKind("pai"), "pai");
});

test("normalizeGuardianKind devolve null para outro, tutor, vazio e ausente", () => {
  for (const raw of ["outro", "tutor", "", "   ", null, undefined]) assert.equal(normalizeGuardianKind(raw), null, String(raw));
});

test("greetingForHour troca nas bordas 5h, 12h e 18h", () => {
  assert.equal(greetingForHour(5), "Bom dia");
  assert.equal(greetingForHour(11), "Bom dia");
  assert.equal(greetingForHour(12), "Boa tarde");
  assert.equal(greetingForHour(17), "Boa tarde");
  for (const h of [18, 23, 0, 4]) assert.equal(greetingForHour(h), "Boa noite", String(h));
});

test("buildAddressBlock de mãe usa mãezinha, o primeiro nome e a saudação do horário", () => {
  const block = buildAddressBlock({ kind: "mae", firstName: "Maria", hour: 9 });
  assert.match(block, /COMO TRATAR ESTA PESSOA E SAUDAR/);
  assert.match(block, /"mãezinha"/);
  assert.match(block, /Maria/);
  assert.match(block, /Bom dia/);
  // O modelo chegou a escrever "māezinha"/"máynha": a instrução pede a grafia exata, com til.
  assert.match(block, /escreva exatamente assim, com til no "ã"/);
});

test("buildAddressBlock de pai usa paizinho", () => {
  assert.match(buildAddressBlock({ kind: "pai", firstName: "João", hour: 15 }), /"paizinho"/);
});

test("buildAddressBlock sem vínculo e com nome chama pelo primeiro nome e proíbe o resto", () => {
  const block = buildAddressBlock({ kind: null, firstName: "Maria", hour: 9 });
  assert.match(block, /Chame pelo primeiro nome \(Maria\)/);
  assert.doesNotMatch(block, /Trate esta pessoa por/);
});

test("buildAddressBlock sem vínculo e sem nome manda não usar tratamento", () => {
  const block = buildAddressBlock({ kind: null, firstName: null, hour: 20 });
  assert.match(block, /Não use tratamento/);
  assert.match(block, /Boa noite/);
});

test("PERSONA_BLOCK traz as regras de voz aprovadas", () => {
  for (const trecho of [
    "um 💙",
    "assistente virtual",
    "uma pergunta por mensagem",
    "mantenha os fatos e os números exatos",
    "não invente",
    "nenhum emoji",
    // Achados da comparação com o prompt antigo (14/12/2026): o bot não pode afirmar ações que não faz
    // nem responder "Não," à pergunta se é um robô.
    "Nunca diga que já registrou, cancelou, remarcou ou agendou",
    'Sou a assistente virtual',
    'nunca comece por "Não"',
    // Revisão final: o agente não recebe vagas, e "a recepção vai verificar" precisa acionar a fila.
    "só cite horário que esteja na seção da agenda",
    "responder AGENDAR",
    'ESCALE (escalar=true, motivo="pediu_humano")',
  ]) {
    assert.ok(PERSONA_BLOCK.includes(trecho), `faltou: ${trecho}`);
  }
});

test("PERSONA_BLOCK não manda mais oferecer horário concreto (o agente não tem vagas)", () => {
  assert.ok(!PERSONA_BLOCK.includes("Ofereça horário concreto"));
});
