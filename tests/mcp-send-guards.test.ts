import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAberturaMessage,
  buildCobrancaMessage,
  chooseSendMode,
  cooldownRemainingMs,
  dailyCapReached,
  formatRemaining,
  isPhoneOptedOut,
  isWithinBusinessHours,
  localDayAndMinutes,
  outsideHoursMessage,
  pickGuardian,
  resolveDailyCap,
} from "../lib/mcp/send-guards-pure.ts";

// Grade: seg–sex 08–18, sáb 08–11:45 (domingo fechado).
const GRADE = [1, 2, 3, 4, 5].map((d) => ({ day_of_week: d, open_time: "08:00:00", close_time: "18:00:00" })).concat([{ day_of_week: 6, open_time: "08:00:00", close_time: "11:45:00" }]);

// 2026-12-15 é terça. Belém = UTC-3.
const at = (iso: string) => new Date(iso);

test("horário: terça às 10h entra, terça às 18h e às 07h59 não", () => {
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-15T13:00:00Z")), true); // 10:00
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-15T21:00:00Z")), false); // 18:00 (fecha)
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-15T10:59:00Z")), false); // 07:59
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-15T11:00:00Z")), true); // 08:00 abre
});

test("horário: sábado só até 11:45 e domingo fechado", () => {
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-19T14:44:00Z")), true); // sáb 11:44
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-19T14:45:00Z")), false); // sáb 11:45
  assert.equal(isWithinBusinessHours(GRADE, at("2026-12-20T13:00:00Z")), false); // domingo 10:00
});

test("horário: grade vazia bloqueia (falha fechada) e a mensagem orienta", () => {
  assert.equal(isWithinBusinessHours([], at("2026-12-15T13:00:00Z")), false);
  assert.match(outsideHoursMessage([]), /não está cadastrado/);
  assert.match(outsideHoursMessage(GRADE), /segunda a sexta, das 08h às 18h/);
});

test("localDayAndMinutes usa o fuso da clínica (UTC-3)", () => {
  assert.deepEqual(localDayAndMinutes(at("2026-12-15T02:30:00Z")), { day: 1, minutes: 23 * 60 + 30 }); // segunda 23:30
});

test("intervalo mínimo de 24 h entre cobranças", () => {
  const now = Date.parse("2026-12-15T15:00:00Z");
  assert.equal(cooldownRemainingMs(null, now), 0);
  assert.equal(cooldownRemainingMs("2026-12-14T14:00:00Z", now), 0); // 25 h atrás
  assert.equal(cooldownRemainingMs("2026-12-14T16:00:00Z", now), 3_600_000); // 23 h atrás: falta 1 h
  assert.equal(cooldownRemainingMs("lixo", now), 0);
  assert.equal(formatRemaining(3_600_000), "1 h");
  assert.equal(formatRemaining(40 * 60_000), "40 min");
});

test("limite diário: padrão 30, aceita MCP_SEND_DAILY_CAP válido e ignora lixo", () => {
  assert.equal(resolveDailyCap(undefined), 30);
  assert.equal(resolveDailyCap(""), 30);
  assert.equal(resolveDailyCap("abc"), 30);
  assert.equal(resolveDailyCap("-5"), 30);
  assert.equal(resolveDailyCap("0"), 30);
  assert.equal(resolveDailyCap("12"), 12);
  assert.equal(dailyCapReached(29, 30), false);
  assert.equal(dailyCapReached(30, 30), true);
});

test("opt-out compara DDD + 8 dígitos, com ou sem 55, 9 e formatação", () => {
  const lista = ["5591988887777", "91 3222-0000"];
  assert.equal(isPhoneOptedOut("+55 91 98888-7777", lista), true);
  assert.equal(isPhoneOptedOut("(91) 8888-7777", lista), true); // cadastro antigo sem o 9
  assert.equal(isPhoneOptedOut("+5591988880000", lista), false);
  assert.equal(isPhoneOptedOut("", lista), false);
  assert.equal(isPhoneOptedOut("+5591988887777", []), false);
});

test("responsável: financeiro com telefone primeiro; sem telefone não serve", () => {
  const a = { id: "a", full_name: "Mãe", phone: "91988887777", is_financial: false };
  const b = { id: "b", full_name: "Pai", phone: "91977776666", is_financial: true };
  const c = { id: "c", full_name: "Avó", phone: "", is_financial: true };
  assert.equal(pickGuardian([a, b])?.id, "b");
  assert.equal(pickGuardian([c, a])?.id, "a");
  assert.equal(pickGuardian([c]), null);
  assert.equal(pickGuardian([]), null);
});

test("modo de envio: janela aberta => cobrança; fechada => abertura só com modelo configurado", () => {
  assert.deepEqual(chooseSendMode(true, undefined), { mode: "cobranca" });
  assert.deepEqual(chooseSendMode(false, "HXabc"), { mode: "abertura", contentSid: "HXabc" });
  const r = chooseSendMode(false, undefined);
  assert.ok("error" in r);
  assert.match(r.error, /módulo de Atendimento/);
});

test("texto da cobrança é o mesmo da recepção e a chave de auditoria é documento_pendente:<key>", () => {
  const m = buildCobrancaMessage("laudo_medico", "João da Silva");
  assert.ok(m);
  assert.equal(m.templateKey, "documento_pendente:laudo_medico");
  assert.match(m.text, /do\(a\) João/);
  assert.match(m.text, /o \*laudo médico\* \(com o CID\)/);
  assert.equal(buildCobrancaMessage("carteirinha", null)?.text.includes("da criança"), true);
  assert.equal(buildCobrancaMessage("inexistente", "João"), null);
});

test("mensagem de abertura usa a variável {{1}} e a chave abertura_documentos (fora do prefixo documento_pendente)", () => {
  const m = buildAberturaMessage("Maria Souza");
  assert.equal(m.templateKey, "abertura_documentos");
  assert.deepEqual(m.variables, { "1": "do(a) Maria" });
  assert.match(m.text, /do\(a\) Maria/);
  assert.deepEqual(buildAberturaMessage(null).variables, { "1": "da criança" });
});
