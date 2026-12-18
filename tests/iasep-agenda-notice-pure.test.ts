// tests/iasep-agenda-notice-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IASEP_NOTICE_INTENT,
  IASEP_NOTICE_REPLY,
  IASEP_WAITLIST_ASK_INTENT,
  decideIasepWaitlistStep,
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
