// Lacunas de caracterização nas funções puras do alvo bots-faq-menu: textos de
// valores particulares (inclusive os preços fixos no código), leitura de
// respostas do menu e escolha do lead por telefone.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PARTICULAR_COMO_FUNCIONA,
  PARTICULAR_PLANS,
  buildParticularPricesCaption,
  buildParticularPricesText,
  lowestPricePerSession,
  normalizeMenuText,
  parseNavReply,
  parseParticularActionReply,
  parseParticularMenuReply,
  parseWelcomeMenuReply,
} from "../lib/welcome-menu-pure.ts";
import { GUARDIAN_PLACEHOLDER_NAME, isPlaceholderGuardianName, pickLeadCandidate, type LeadCandidate } from "../lib/whatsapp-lead-pure.ts";

test("PINADO: preços particulares fixos no código (reserva do bot): avulsa R$ 312,50 até Voo Livre R$ 6.000, neuro R$ 2.500", () => {
  assert.deepEqual(
    PARTICULAR_PLANS.map((p) => [p.name, p.sessions, p.price]),
    [
      ["Encontro (sessão avulsa)", 1, 312.5],
      ["Primeiro Passo", 4, 1190],
      ["Laço", 8, 2300],
      ["Vínculo", 12, 3300],
      ["Turma", 16, 4250],
      ["Abraço", 20, 5130],
      ["Voo Livre", 24, 6000],
    ],
  );
  const text = buildParticularPricesText();
  assert.match(text, /💙 \*Encontro \(sessão avulsa\)\*: R\$ 312,50\n/);
  assert.match(text, /💙 \*Primeiro Passo\* · 4 sessões\/mês: R\$ 1\.190\n/);
  assert.match(text, /💙 \*Voo Livre\* · 24 sessões\/mês: R\$ 6\.000\n/);
  assert.match(text, /a partir de R\$ 250 por sessão no plano mais completo/);
  assert.match(text, /A avaliação neuropsicológica tem valor fechado de R\$ 2\.500\./);
  assert.match(text, /cartão de crédito em até 3x sem juros/);
  assert.match(text, /3 sessões seguidas\) conta como 3 sessões/);
});

test("PINADO: o texto de 'Como funciona' também fixa a sessão avulsa em R$ 312,50", () => {
  assert.match(PARTICULAR_COMO_FUNCIONA, /sessão avulsa de R\$ 312,50/);
});

test("texto de valores usa os planos recebidos (catálogo do banco) e formata centavos", () => {
  const plans = [
    { name: "Plano A", sessions: 3, price: 100.5 },
    { name: "Plano B", sessions: 1, price: 99 },
  ];
  const text = buildParticularPricesText(plans);
  assert.match(text, /\*Plano A\* · 3 sessões\/mês: R\$ 100,50/);
  assert.match(text, /\*Plano B\*: R\$ 99\n/);
  assert.match(text, /a partir de R\$ 33,50 por sessão/);
  assert.doesNotMatch(text, /Primeiro Passo/);
  assert.equal(lowestPricePerSession(plans), 33.5);
  assert.match(buildParticularPricesCaption(plans), /a partir de R\$ 33,50/);
});

test("legenda da arte de valores resume a regra e o parcelamento", () => {
  const caption = buildParticularPricesCaption();
  assert.match(caption, /conta como 1 sessão do plano/);
  assert.match(caption, /a partir de R\$ 250/);
  assert.match(caption, /cartão de crédito em até 3x sem juros/);
  assert.match(caption, /Responda \*1\* para agendar a avaliação ou \*2\* para voltar/);
});

test("normalizeMenuText tira acento, emoji de seta, marcações e pontuação", () => {
  assert.equal(normalizeMenuText("  ↩️ *Voltar* ao menu!!  "), "voltar ao menu");
  assert.equal(normalizeMenuText(null), "");
  assert.equal(normalizeMenuText("Atendimento   PARTICULAR"), "atendimento particular");
});

test("leitura das respostas: número 0 e número alto não escolhem opção do menu principal", () => {
  assert.equal(parseWelcomeMenuReply({ body: "0" }), null);
  assert.equal(parseWelcomeMenuReply({ body: "8" }), null);
  assert.equal(parseWelcomeMenuReply({ body: "7" }), "menu_outros");
  assert.equal(parseWelcomeMenuReply({ listId: "menu_plano", body: "qualquer" }), "menu_plano");
  assert.equal(parseWelcomeMenuReply({ listId: "part_valores", body: "1" }), null);
});

test("submenu Particular: o último número volta; 'voltar ao menu' por título também", () => {
  assert.equal(parseParticularMenuReply({ body: "5" }), "nav_back");
  assert.equal(parseParticularMenuReply({ body: "4" }), "part_humano");
  assert.equal(parseParticularMenuReply({ body: "voltar ao menu" }), "nav_back");
  assert.equal(parseParticularMenuReply({ body: "6" }), null);
});

test("telas de ação: título 'Agendar avaliação' vale como 1; outros números não", () => {
  assert.equal(parseParticularActionReply({ body: "Agendar avaliação" }), "part_agendar");
  assert.equal(parseParticularActionReply({ body: "3" }), null);
  assert.equal(parseParticularActionReply({ buttonPayload: "part_agendar" }), "part_agendar");
});

test("VOLTAR/MENU: frases dentro de outra frase não contam", () => {
  assert.equal(parseNavReply({ body: "quero voltar para casa" }), null);
  assert.equal(parseNavReply({ body: "Menu Principal" }), "menu");
  assert.equal(parseNavReply({ body: "ver opções" }), "menu");
  assert.equal(parseNavReply({ body: "Retornar" }), "back");
});

const cand = (over: Partial<LeadCandidate>): LeadCandidate => ({
  patientId: "p",
  fullName: "Fulano de Tal",
  birthDate: "2020-01-01",
  status: "ativo",
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});

test("pickLeadCandidate sem nome nem nascimento: o 'interessado' mais recente; sem nenhum, o mais recente", () => {
  const list = [
    cand({ patientId: "a", status: "interessado", createdAt: "2026-01-01T00:00:00Z" }),
    cand({ patientId: "b", status: "interessado", createdAt: "2026-03-01T00:00:00Z" }),
    cand({ patientId: "c", status: "ativo", createdAt: "2026-05-01T00:00:00Z" }),
  ];
  assert.equal(pickLeadCandidate(list, {})?.patientId, "b");
  assert.equal(pickLeadCandidate(list.filter((c) => c.status === "ativo"), {})?.patientId, "c");
  assert.equal(pickLeadCandidate([], {}), null);
});

test("pickLeadCandidate só com nome: o mais antigo com o mesmo primeiro nome; só com nascimento: o mais antigo daquela data", () => {
  const list = [
    cand({ patientId: "new", fullName: "Maria Clara", birthDate: "2020-01-01", createdAt: "2026-06-01T00:00:00Z" }),
    cand({ patientId: "old", fullName: "Maria Clara", birthDate: "2020-01-01", createdAt: "2026-01-01T00:00:00Z" }),
    cand({ patientId: "other", fullName: "Pedro Paulo", birthDate: "2018-02-02" }),
  ];
  assert.equal(pickLeadCandidate(list, { childName: "Maria Clara" })?.patientId, "old");
  assert.equal(pickLeadCandidate(list, { childBirthDate: "2020-01-01" })?.patientId, "old");
  assert.equal(pickLeadCandidate(list, { childBirthDate: "2019-09-09" }), null);
  assert.equal(pickLeadCandidate(list, { childName: "Joana Dark" }), null);
});

test("responsável: rótulo neutro e o antigo valem como 'sem nome'", () => {
  assert.equal(GUARDIAN_PLACEHOLDER_NAME, "Responsável");
  assert.equal(isPlaceholderGuardianName("Responsável (contato WhatsApp)"), true);
  assert.equal(isPlaceholderGuardianName("  "), true);
  assert.equal(isPlaceholderGuardianName(null), true);
  assert.equal(isPlaceholderGuardianName("Maria Souza"), false);
});
