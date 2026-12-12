// tests/anamnesis-bot-pure.test.ts
//
// Validação das respostas do bot de anamnese (lib/anamnesis-bot-pure.ts):
// e-mail do responsável (com a recusa contestada uma vez) e nome completo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOT_THERAPY_VALUES,
  assignDocumentSlots,
  canonicalAnamnesisStep,
  decideGuardianEmailStep,
  isAgendarIntent,
  isOrientationAccept,
  isBareAgendarCommand,
  isDoneAnswer,
  isNoDocumentAnswer,
  isSkipAnswer,
  parseExitCommand,
  parseFullNameAnswer,
  parseGuardianEmailAnswer,
  parsePlanAnswer,
  parseTherapiesAnswer,
  parseYesNo,
} from "../lib/anamnesis-bot-pure.ts";
import { normalizeEmail, normalizeFullName } from "../lib/whatsapp-lead-pure.ts";

const parseEmail = (raw: string | null | undefined) => parseGuardianEmailAnswer(raw, normalizeEmail);
const decide = (raw: string | null | undefined, again: boolean) => decideGuardianEmailStep(raw, again, normalizeEmail);
const parseName = (raw: string | null | undefined) => parseFullNameAnswer(raw, normalizeFullName);

test("parseGuardianEmailAnswer: e-mail válido é normalizado", () => {
  assert.deepEqual(parseEmail("  Maria.Silva@Gmail.COM "), {
    kind: "email",
    email: "maria.silva@gmail.com",
  });
});

test("parseGuardianEmailAnswer: formatos inválidos", () => {
  for (const raw of ["maria", "maria@", "maria@gmail", "@gmail.com", "maria @gmail.com", "", "meu email é maria@x.com"]) {
    assert.deepEqual(parseEmail(raw), { kind: "invalid" }, raw);
  }
  assert.deepEqual(parseEmail(null), { kind: "invalid" });
  assert.deepEqual(parseEmail(undefined), { kind: "invalid" });
});

test("isSkipAnswer: reconhece recusas curtas com/sem acento e pontuação", () => {
  for (const raw of ["não tenho", "Não tenho.", "NAO", "n", "pular", "Pular!", "não possuo", "não tenho e-mail", "sem email", "prefiro não"]) {
    assert.equal(isSkipAnswer(raw), true, raw);
  }
});

test("isSkipAnswer: não confunde e-mail nem frase longa com recusa", () => {
  for (const raw of ["nao@gmail.com", "pular@x.com", "", "   ", "sim", "joao", "não tenho certeza qual e-mail usar aqui no celular do meu marido"]) {
    assert.equal(isSkipAnswer(raw), false, raw);
  }
  assert.equal(isSkipAnswer(null), false);
});

test("decideGuardianEmailStep: e-mail válido grava em qualquer rodada", () => {
  assert.deepEqual(decide("a@b.com", false), { action: "save", email: "a@b.com" });
  assert.deepEqual(decide("a@b.com", true), { action: "save", email: "a@b.com" });
});

test("decideGuardianEmailStep: primeira recusa pede de novo, segunda é aceita", () => {
  assert.deepEqual(decide("não tenho", false), { action: "reask" });
  assert.deepEqual(decide("pular", false), { action: "reask" });
  assert.deepEqual(decide("não tenho", true), { action: "accept_skip" });
});

test("decideGuardianEmailStep: texto inválido não consome a recusa", () => {
  assert.deepEqual(decide("asdf", false), { action: "invalid" });
  assert.deepEqual(decide("asdf", true), { action: "invalid" });
});

test("parseFullNameAnswer: exige pelo menos 2 palavras", () => {
  assert.equal(parseName("Maria"), null);
  assert.equal(parseName("  Maria  "), null);
  assert.equal(parseName(""), null);
  assert.equal(parseName("Maria   da  Silva"), "Maria da Silva");
  assert.equal(parseName("  João Pedro "), "João Pedro");
});

test("parseFullNameAnswer: recusa dígitos e e-mail", () => {
  assert.equal(parseName("Maria 123"), null);
  assert.equal(parseName("maria@x.com"), null);
  assert.equal(parseName(null), null);
});

test("parseFullNameAnswer: recusa frase de chat no lugar do nome", () => {
  for (const raw of ["Qual o endereço da clínica", "Onde fica a clínica?", "Bom dia, gostaria de informações", "Quero agendar uma avaliação"]) {
    assert.equal(parseName(raw), null, raw);
  }
  assert.equal(parseName("Ana Paula de Souza Lima"), "Ana Paula de Souza Lima");
});

// ---------------------------------------------------------------------
// Fluxo AGENDAR enxuto
// ---------------------------------------------------------------------

test("parseYesNo: só a resposta inteira conta", () => {
  for (const raw of ["Sim", "SIM!", "s", "tenho", "Sim, já tenho"]) assert.equal(parseYesNo(raw), "yes", raw);
  for (const raw of ["Não", "nao", "N", "ainda não", "Não tenho."]) assert.equal(parseYesNo(raw), "no", raw);
  // Antes: "não sei" virava NÃO (resetava o fluxo) e "assim" virava SIM.
  for (const raw of ["não sei", "assim", "simples", "nao sei se tenho", "", "ok"]) assert.equal(parseYesNo(raw), null, raw);
});

test("isAgendarIntent: palavra inteira e sem negação", () => {
  for (const raw of ["AGENDAR", "Quero agendar", "gostaria de agendar uma avaliação", "marcar avaliação", "Marcar uma consulta", "anamnese"]) {
    assert.equal(isAgendarIntent(raw), true, raw);
  }
  for (const raw of ["reagendar", "preciso reagendar a sessão", "não quero agendar", "nao vou agendar agora", "como funciona o agendamento?", "oi", ""]) {
    assert.equal(isAgendarIntent(raw), false, raw);
  }
});

test("isBareAgendarCommand: só a palavra sozinha abre o fluxo", () => {
  for (const raw of ["AGENDAR", "agendar!", " Agendar ", "anamnese"]) assert.equal(isBareAgendarCommand(raw), true, raw);
  for (const raw of [
    "Olá! Quero agendar uma avaliação no Centro de Terapia Comportamental FaçaAmigos (vim pelo site).",
    "Quero agendar",
    "marcar avaliação",
    "reagendar",
    "",
  ]) {
    assert.equal(isBareAgendarCommand(raw), false, raw);
  }
});

test("isNoDocumentAnswer: recusa ou 'envio depois'", () => {
  for (const raw of ["não tenho", "Não", "envio depois", "Mando depois", "não tenho agora"]) assert.equal(isNoDocumentAnswer(raw), true, raw);
  for (const raw of ["?", "qual documento?", "sim", "o rg do pai serve?"]) assert.equal(isNoDocumentAnswer(raw), false, raw);
});

test("parseExitCommand: parar x atendente", () => {
  assert.equal(parseExitCommand("PARAR"), "stop");
  assert.equal(parseExitCommand("cancelar agendamento"), "stop");
  assert.equal(parseExitCommand("Atendente"), "human");
  assert.equal(parseExitCommand("quero falar com alguem"), "human");
  assert.equal(parseExitCommand("falar com atendente por favor"), "human");
  // VOLTAR/MENU saem do fluxo e reabrem o menu inicial.
  assert.equal(parseExitCommand("VOLTAR"), "back");
  assert.equal(parseExitCommand("menu"), "back");
  assert.equal(parseExitCommand("voltar ao menu"), "back");
  assert.equal(parseExitCommand("quero voltar para casa amanhã cedo"), null);
  assert.equal(parseExitCommand("Maria Silva"), null);
  assert.equal(parseExitCommand("qual o telefone da recepção?"), null);
  assert.equal(parseExitCommand("a recepção abre que horas"), null);
  assert.equal(parseExitCommand("não posso parar de trabalhar nesse horário da tarde"), null);
});

test("parsePlanAnswer: particular, convênio atendido, genérico, não atendido", () => {
  const insurers = [
    { id: "1", name: "IASEP" },
    { id: "2", name: "PROASA" },
  ];
  assert.deepEqual(parsePlanAnswer("Particular", insurers), { kind: "particular" });
  assert.deepEqual(parsePlanAnswer("iasep", insurers), { kind: "insurer", id: "1", name: "IASEP" });
  assert.deepEqual(parsePlanAnswer("É pelo Proasa", insurers), { kind: "insurer", id: "2", name: "PROASA" });
  assert.deepEqual(parsePlanAnswer("Convênio", insurers), { kind: "generic_convenio" });
  assert.deepEqual(parsePlanAnswer("plano de saúde", insurers), { kind: "generic_convenio" });
  assert.deepEqual(parsePlanAnswer("Unimed", insurers), { kind: "not_served", typed: "Unimed" });
  assert.deepEqual(parsePlanAnswer("sim", insurers), { kind: "invalid" });
  assert.deepEqual(parsePlanAnswer("", insurers), { kind: "invalid" });
});

test("parsePlanAnswer: plano já identificado bloqueia PARTICULAR", () => {
  const insurers = [{ id: "1", name: "IASEP" }];
  assert.deepEqual(parsePlanAnswer("particular", insurers, insurers[0]), { kind: "particular_blocked", known: insurers[0] });
  assert.deepEqual(parsePlanAnswer("iasep", insurers, insurers[0]), { kind: "insurer", id: "1", name: "IASEP" });
  assert.deepEqual(parsePlanAnswer("particular", insurers, null), { kind: "particular" });
});

test("canonicalAnamnesisStep: etapas antigas continuam valendo", () => {
  assert.equal(canonicalAnamnesisStep("awaiting_guardian_cpf"), "legacy_identity");
  assert.equal(canonicalAnamnesisStep("awaiting_guardian_email"), "legacy_identity");
  assert.equal(canonicalAnamnesisStep("awaiting_payment_mode"), "awaiting_plan");
  assert.equal(canonicalAnamnesisStep("awaiting_has_laudo"), "awaiting_laudo");
  assert.equal(canonicalAnamnesisStep("awaiting_laudo_pdf"), "awaiting_laudo");
  assert.equal(canonicalAnamnesisStep("awaiting_has_guia"), "awaiting_carteirinha");
  assert.equal(canonicalAnamnesisStep("awaiting_carteirinha_frente"), "awaiting_carteirinha");
  assert.equal(canonicalAnamnesisStep("awaiting_documento_identidade"), "awaiting_documento_identidade");
  assert.equal(canonicalAnamnesisStep("pending_supervisor"), "pending_supervisor");
});

test("parseTherapiesAnswer: números, apelidos, várias terapias, não sei e inválido", () => {
  const options = [
    { value: "fonoaudiologia", label: "Fonoaudiologia" },
    { value: "terapia_ocupacional", label: "Terapia Ocupacional" },
    { value: "psicologia_aba", label: "Psicologia ABA" },
    { value: "psicopedagogia", label: "Psicopedagogia" },
  ];
  assert.deepEqual(parseTherapiesAnswer("1 e 3", options), {
    kind: "therapies",
    values: ["fonoaudiologia", "psicologia_aba"],
    labels: ["Fonoaudiologia", "Psicologia ABA"],
  });
  assert.deepEqual(parseTherapiesAnswer("2", options), {
    kind: "therapies",
    values: ["terapia_ocupacional"],
    labels: ["Terapia Ocupacional"],
  });
  assert.deepEqual(parseTherapiesAnswer("Fono e TO", options), {
    kind: "therapies",
    values: ["fonoaudiologia", "terapia_ocupacional"],
    labels: ["Fonoaudiologia", "Terapia Ocupacional"],
  });
  // "psico" não pode casar com psicopedagogia (palavra inteira)
  assert.deepEqual(parseTherapiesAnswer("psicopedagogia", options), {
    kind: "therapies",
    values: ["psicopedagogia"],
    labels: ["Psicopedagogia"],
  });
  assert.deepEqual(parseTherapiesAnswer("Não sei", options), { kind: "unsure" });
  assert.deepEqual(parseTherapiesAnswer("quero uma avaliação", options), { kind: "unsure" });
  assert.deepEqual(parseTherapiesAnswer("9", options), { kind: "invalid" });
  assert.deepEqual(parseTherapiesAnswer("talvez amanhã", options), { kind: "invalid" });
  assert.deepEqual(parseTherapiesAnswer("", options), { kind: "invalid" });
});

test("BOT_THERAPY_VALUES: sem repetidas e cada posição da lista é reconhecida pelo número", () => {
  const options = BOT_THERAPY_VALUES.map((value) => ({ value, label: value.replace(/_/g, " ") }));
  assert.equal(new Set(BOT_THERAPY_VALUES).size, BOT_THERAPY_VALUES.length);
  options.forEach((option, index) => {
    const answer = parseTherapiesAnswer(String(index + 1), options);
    assert.deepEqual(answer, { kind: "therapies", values: [option.value], labels: [option.label] });
  });
});

test("isDoneAnswer reconhece o PRONTO e variações curtas, nada além", () => {
  for (const ok of ["PRONTO", "pronto!", "Pronto, obrigada", "feito", "Era isso", "já enviei tudo", "terminei"]) {
    assert.equal(isDoneAnswer(ok), true, ok);
  }
  for (const no of ["", "ainda não", "qual o endereço?", "estou mandando", "sim", "não tenho"]) {
    assert.equal(isDoneAnswer(no), false, no);
  }
});

test("assignDocumentSlots respeita a categoria da IA e usa a ordem só para o que sobrou", () => {
  const classified = assignDocumentSlots([
    { pointer: "p/rg", category: "documento_identidade" },
    { pointer: "p/cart1", category: "carteirinha" },
    { pointer: "p/laudo", category: "laudo" },
    { pointer: "p/cart2", category: "carteirinha" },
    { pointer: "p/guia", category: "autorizacao" },
  ]);
  assert.deepEqual(classified, {
    laudo: "p/laudo",
    guia: "p/guia",
    carteirinha_frente: "p/cart1",
    carteirinha_verso: "p/cart2",
    documento_identidade: "p/rg",
  });

  const guess = assignDocumentSlots([
    { pointer: "p/a", category: "outro" },
    { pointer: "p/b", category: "outro" },
    { pointer: "p/c", category: "outro" },
    { pointer: "p/d", category: "outro" },
  ]);
  assert.deepEqual(guess, { laudo: "p/a", carteirinha_frente: "p/b", carteirinha_verso: "p/c", documento_identidade: "p/d" });

  const mixed = assignDocumentSlots([
    { pointer: "p/x", category: "outro" },
    { pointer: "p/cart.pdf", category: "carteirinha" },
  ]);
  assert.deepEqual(mixed, { laudo: "p/x", carteirinha_frente: "p/cart.pdf", carteirinha_verso: "p/cart.pdf" });

  assert.deepEqual(assignDocumentSlots([]), {});
});

test("isOrientationAccept: aceite do convite sim, 'não quero' e nome de plano não", () => {
  for (const ok of ["QUERO", "Quero!", "sim", "Sim, quero", "pode marcar", "quero sim", "quero marcar", "claro"]) {
    assert.equal(isOrientationAccept(ok), true, ok);
  }
  for (const no of ["não quero", "nao", "Unimed", "quero saber o valor", "", "Bradesco Saúde"]) {
    assert.equal(isOrientationAccept(no), false, no);
  }
});
