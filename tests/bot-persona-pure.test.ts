// tests/bot-persona-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAddressBlock, stripDiminutives, greetingForHour, PERSONA_BLOCK } from "../lib/bot-persona-pure.ts";

test("greetingForHour troca nas bordas 5h, 12h e 18h", () => {
  assert.equal(greetingForHour(5), "Bom dia");
  assert.equal(greetingForHour(11), "Bom dia");
  assert.equal(greetingForHour(12), "Boa tarde");
  assert.equal(greetingForHour(17), "Boa tarde");
  for (const h of [18, 23, 0, 4]) assert.equal(greetingForHour(h), "Boa noite", String(h));
});

test("buildAddressBlock com nome: primeiro nome, você, sem senhora", () => {
  const block = buildAddressBlock({ firstName: "Maria", hour: 9 });
  assert.match(block, /COMO TRATAR ESTA PESSOA E SAUDAR/);
  assert.match(block, /Bom dia/);
  assert.match(block, /Chame pelo primeiro nome \(Maria\) e use "você"/);
  assert.match(block, /Não use "senhora" nem "senhor"/);
});

test("buildAddressBlock sem nome usa você, sem tratamento", () => {
  const block = buildAddressBlock({ firstName: null, hour: 20 });
  assert.match(block, /Use "você"/);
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

test("PERSONA_BLOCK pede tom casual, resposta curta e proíbe os diminutivos, mesmo que apareçam no histórico", () => {
  assert.match(PERSONA_BLOCK, /Tom casual/);
  assert.match(PERSONA_BLOCK, /1 a 2 frases curtas/);
  assert.match(PERSONA_BLOCK, /NUNCA chame ninguém de "mãezinha", "paizinho", "mamãe", "papai"/);
  assert.match(PERSONA_BLOCK, /mesmo que apareçam no histórico/);
});

test("stripDiminutives tira o vocativo e mantém o resto da mensagem", () => {
  for (const [entrada, saida] of [
    ["Bom dia, mãezinha! 💙 Como a senhora está?", "Bom dia! 💙 Como a senhora está?"],
    ["Bom dia, mãezinha, tudo certo.", "Bom dia, tudo certo."],
    ["Boa Tarde mãezinha, vou verificar", "Boa Tarde, vou verificar"],
    ["Ficamos no seu aguardo, mãezinha 💙", "Ficamos no seu aguardo 💙"],
    ["Como posso ajudar, mamãe ou papai? 💙", "Como posso ajudar? 💙"],
    ["Mãezinha, se quiser, envie a foto.", "Se quiser, envie a foto."],
    ["Certo.\nPaizinho, envie a foto.", "Certo.\nEnvie a foto."],
    ["Entendi, māezinha!", "Entendi!"],
  ]) assert.equal(stripDiminutives(entrada), saida);
});

test("stripDiminutives troca a menção no meio da frase por mãe/pai e não mexe em mais nada", () => {
  assert.equal(stripDiminutives("Peça para a mamãe enviar o RG."), "Peça para a mãe enviar o RG.");
  const neutra = "A mãe ou o pai pode enviar o laudo da Mãezita, sem pressa.\n\n• RG\n• Laudo";
  assert.equal(stripDiminutives(neutra), neutra);
});

test("PERSONA_BLOCK não manda mais oferecer horário concreto (o agente não tem vagas)", () => {
  assert.ok(!PERSONA_BLOCK.includes("Ofereça horário concreto"));
});
