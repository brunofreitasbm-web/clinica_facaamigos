// tests/iasep-agenda-notice-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IASEP_NOTICE_INTENT,
  IASEP_NOTICE_REPLY,
  IASEP_WAITLIST_ASK_INTENT,
  decideIasepWaitlistStep,
  decideIasepWaitlistStepFromRecent,
  iasepDraftsOutsideWaitlist,
  isIasepInsurerName,
  isIasepNoticeActive,
  mentionsIasep,
} from "../lib/iasep-agenda-notice-pure.ts";

test("reconhece IASEP em qualquer grafia e só como palavra inteira", () => {
  for (const msg of ["IAsEP", "iasep", "Meu plano é o Iasep", "vocês atendem IASEP?", "plano IASEP."]) {
    assert.equal(mentionsIasep(msg), true, msg);
  }
  for (const msg of ["", "Oi", "Bradesco", "iasepx", "plano proasa"]) {
    assert.equal(mentionsIasep(msg), false, msg);
  }
});

test("nome de convênio cadastrado", () => {
  assert.equal(isIasepInsurerName("IASEP"), true);
  assert.equal(isIasepInsurerName("PROASA"), false);
  assert.equal(isIasepInsurerName(null), false);
});

test("aviso vale até 3/1/2027 e some a partir de 4/1/2027", () => {
  assert.equal(isIasepNoticeActive(new Date("2026-12-17T12:00:00Z")), true);
  assert.equal(isIasepNoticeActive(new Date("2027-01-03T23:00:00Z")), true);
  assert.equal(isIasepNoticeActive(new Date("2027-01-04T00:00:00Z")), false);
});

test("texto traz a data de retomada e a saída para a lista de espera", () => {
  assert.match(IASEP_NOTICE_REPLY, /4 de janeiro de 2027/);
  assert.match(IASEP_NOTICE_REPLY, /lista de espera/);
  assert.match(IASEP_NOTICE_REPLY, /Digite \*1\*/);
});

test("lista de espera: 1 (ou o texto do aviso antigo) pede os dados; a resposta seguinte registra", () => {
  for (const msg of ["1", " 1. ", "Sim", "quero", "LISTA DE ESPERA", "quero entrar na lista de espera"]) {
    assert.equal(decideIasepWaitlistStep(IASEP_NOTICE_INTENT, msg), "ask", msg);
  }
  for (const msg of ["", "2", "qual o endereço?", "ok"]) {
    assert.equal(decideIasepWaitlistStep(IASEP_NOTICE_INTENT, msg), null, msg);
  }
  assert.equal(decideIasepWaitlistStep(IASEP_WAITLIST_ASK_INTENT, "Maria, 5 anos, fono"), "register");
  assert.equal(decideIasepWaitlistStep(IASEP_WAITLIST_ASK_INTENT, "1"), "ask");
  assert.equal(decideIasepWaitlistStep(IASEP_WAITLIST_ASK_INTENT, "   "), null);
  assert.equal(decideIasepWaitlistStep("menu_inicial", "1"), null);
  assert.equal(decideIasepWaitlistStep(null, "lista de espera"), null);
});

test("1 tardio: vale se só o FAQ ou a IA responderam entre o aviso e o 1", () => {
  assert.equal(decideIasepWaitlistStepFromRecent([IASEP_NOTICE_INTENT], "1"), "ask");
  assert.equal(decideIasepWaitlistStepFromRecent(["faq_outro", IASEP_NOTICE_INTENT], "1"), "ask");
  assert.equal(decideIasepWaitlistStepFromRecent(["faq_outro", "ia_indisponivel", IASEP_NOTICE_INTENT], "lista de espera"), "ask");
  assert.equal(decideIasepWaitlistStepFromRecent([IASEP_WAITLIST_ASK_INTENT, IASEP_NOTICE_INTENT], "Maria, 5 anos"), "register");
});

test("1 tardio: outro fluxo no meio encerra a chance e texto comum não entra na lista", () => {
  assert.equal(decideIasepWaitlistStepFromRecent(["oferta_primeira_avaliacao", IASEP_NOTICE_INTENT], "1"), null);
  assert.equal(decideIasepWaitlistStepFromRecent(["menu_inicial", IASEP_NOTICE_INTENT], "1"), null);
  assert.equal(decideIasepWaitlistStepFromRecent(["faq_outro", IASEP_NOTICE_INTENT], "qual o endereço?"), null);
  assert.equal(decideIasepWaitlistStepFromRecent(["faq_outro"], "1"), null);
  assert.equal(decideIasepWaitlistStepFromRecent([], "1"), null);
});

test("alerta: conta rascunho do IASEP fora da lista, uma vez por telefone", () => {
  const drafts = [
    { source_phone: "+5591988887777", complaint_hint: "Plano IASEP, quer fono" },
    { source_phone: "5591988887777", complaint_hint: "IASEP de novo" },
    { source_phone: "+5591911112222", insurer_name: "IASEP" },
    { source_phone: "+5591933334444", complaint_hint: "Unimed" },
    { source_phone: "+5591955556666", complaint_hint: "iasep" },
  ];
  const out = iasepDraftsOutsideWaitlist(drafts, ["5591955556666"]);
  assert.deepEqual(out.map((d) => d.source_phone), ["+5591988887777", "+5591911112222"]);
});
