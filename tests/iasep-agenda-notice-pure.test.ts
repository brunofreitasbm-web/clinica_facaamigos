// tests/iasep-agenda-notice-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IASEP_NOTICE_REPLY,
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
  assert.match(IASEP_NOTICE_REPLY, /LISTA DE ESPERA/);
});
