// tests/family-otp-pure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OTP_MIN_INTERVAL_MS,
  canIssueOtp,
  findGuardianByPhone,
  generateOtpCode,
  generateSessionPassword,
  hashOtpCode,
  isValidEmail,
  maskEmail,
  pickOtpChannel,
  normalizeDigits,
  otpMatches,
  signerCpfMatches,
} from "../lib/family-otp-pure.ts";

const KEY = "chave-de-teste";

test("OTP: sempre 6 dígitos e não repete sempre o mesmo valor", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const c = generateOtpCode();
    assert.match(c, /^\d{6}$/);
    assert.ok(Number(c) >= 100000);
    seen.add(c);
  }
  assert.ok(seen.size > 100);
});

test("OTP guardado com hash: não contém o código e confere só com o código certo", () => {
  const stored = hashOtpCode("123456", KEY, "11999998888");
  assert.ok(!stored.includes("123456"));
  assert.ok(otpMatches(stored, "123456", KEY, "11999998888"));
  assert.ok(!otpMatches(stored, "123457", KEY, "11999998888"));
  // o hash amarra o telefone: o mesmo código para outro número não confere
  assert.ok(!otpMatches(stored, "123456", KEY, "11888887777"));
  // chave diferente (quem só leu o banco) não valida
  assert.ok(!otpMatches(stored, "123456", "outra", "11999998888"));
});

test("OTP legado em texto puro segue valendo até expirar", () => {
  assert.ok(otpMatches("654321", "654321", KEY, "11999998888"));
  assert.ok(!otpMatches("654321", "654322", KEY, "11999998888"));
});

test("limite de um código por minuto por telefone", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  assert.ok(canIssueOtp(null, now));
  assert.ok(!canIssueOtp(new Date(now - 10_000).toISOString(), now));
  assert.ok(canIssueOtp(new Date(now - OTP_MIN_INTERVAL_MS).toISOString(), now));
});

test("senha de sessão da família: aleatória, longa e sem relação com o telefone", () => {
  const a = generateSessionPassword();
  const b = generateSessionPassword();
  assert.notEqual(a, b);
  assert.ok(a.length >= 40);
  assert.ok(!a.includes("11999998888"));
});

test("telefone: normaliza DDI 55 e formatação", () => {
  assert.equal(normalizeDigits("+55 (11) 99999-8888"), "11999998888");
  assert.equal(normalizeDigits("11999998888"), "11999998888");
  assert.equal(normalizeDigits("(11) 3333-4444"), "1133334444");
});

test("assinatura: o telefone do OTP precisa ser de um responsável do paciente do documento", () => {
  const guardians = [
    { id: "g1", phone: "(11) 99999-8888", cpf: "123.456.789-00" },
    { id: "g2", phone: null, cpf: null },
  ];
  assert.equal(findGuardianByPhone(guardians, "11999998888")?.id, "g1");
  assert.equal(findGuardianByPhone(guardians, "11888887777"), null);
  assert.equal(findGuardianByPhone(guardians, ""), null);
  assert.equal(findGuardianByPhone([], "11999998888"), null);
});

test("assinatura: CPF informado tem de bater com o cadastrado (sem cadastro, aceita)", () => {
  assert.ok(signerCpfMatches("123.456.789-00", "12345678900"));
  assert.ok(!signerCpfMatches("123.456.789-00", "111.111.111-11"));
  assert.ok(signerCpfMatches(null, "111.111.111-11"));
});

test("e-mail mascarado não revela o endereço", () => {
  assert.equal(maskEmail("maria@exemplo.com"), "ma***@exemplo.com");
  assert.equal(maskEmail("sem-arroba"), "***");
});

// --- Estáticos: o desenho precisa continuar valendo no código das actions ---

const otpActions = readFileSync("app/login/otp-actions.ts", "utf8");
const signature = readFileSync("app/assinar/[documentId]/signature-actions.ts", "utf8");

test("login da família: sem senha derivável, sem Math.random, sem OTP em texto puro", () => {
  assert.doesNotMatch(otpActions, /OtpAuth_Resp_/);
  assert.doesNotMatch(otpActions, /clinic_id\.slice/);
  assert.doesNotMatch(otpActions, /Math\.random/);
  assert.match(otpActions, /generateSessionPassword\(\)/);
  assert.match(otpActions, /hashOtpCode\(/);
  assert.doesNotMatch(otpActions, /\n\s+code,\n/); // não grava o código puro na coluna
});

test("assinatura: sem fallback por CPF para achar o responsável e demo fora de produção", () => {
  assert.doesNotMatch(signature, /g\.cpf && g\.cpf\.replace/);
  assert.match(signature, /findGuardianByPhone\(/);
  assert.match(signature, /isDevEnvironment\(\)/);
  assert.doesNotMatch(signature, /params\.documentId !== "doc-9823"/);
});

test("assinatura: a conferência do telefone vem antes de gastar o OTP", () => {
  const fn = signature.slice(signature.indexOf("export async function confirmDocumentSignature"));
  assert.ok(fn.indexOf("findGuardianByPhone(") < fn.indexOf('.from("family_otp_codes")'));
});

test("e-mail do documento assinado: sem destino nem texto vindos do cliente", () => {
  const fn = signature.slice(signature.indexOf("export async function sendSignedDocumentEmail"));
  assert.doesNotMatch(fn, /params\.recipientEmail/);
  assert.doesNotMatch(fn, /params\.signerName/);
  assert.match(fn, /document_signatures/);
  assert.match(fn, /email_sent_to/);
  assert.ok(fn.indexOf("Este documento ainda não foi assinado") < fn.indexOf("sendEmail("));
});

test("canal do código: WhatsApp no 1º acesso; e-mail depois, se houver e-mail válido", () => {
  assert.equal(pickOtpChannel({ firstLoginAt: null, email: "a@b.com" }), "whatsapp");
  assert.equal(pickOtpChannel({ firstLoginAt: "2026-12-01", email: "a@b.com" }), "email");
  assert.equal(pickOtpChannel({ firstLoginAt: "2026-12-01", email: null }), "whatsapp");
  assert.equal(pickOtpChannel({ firstLoginAt: "2026-12-01", email: "sem-arroba" }), "whatsapp");
  assert.equal(pickOtpChannel({ firstLoginAt: "2026-12-01", email: "a@b.com" }, true), "whatsapp");
  assert.ok(isValidEmail(" mae@gmail.com ") && !isValidEmail("mae@") && !isValidEmail(""));
});
