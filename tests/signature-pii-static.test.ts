// tests/signature-pii-static.test.ts
//
// /assinar/[documentId] não tem sessão: a action de leitura é pública. Ela não pode devolver CPF,
// telefone nem nome do responsável (LGPD); o usuário digita telefone e CPF e o servidor confere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { maskCpf, maskPhone, maskPersonName, signatureValidationCode } from "../lib/pii-mask.ts";

const ACTIONS = readFileSync("app/assinar/[documentId]/signature-actions.ts", "utf8").replace(/\r\n/g, "\n");
const PAGE = readFileSync("app/assinar/[documentId]/page.tsx", "utf8").replace(/\r\n/g, "\n");

function sliceFn(src: string, startMarker: string, endMarker: string): string {
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, `trecho ${startMarker} não encontrado`);
  return src.slice(a, b);
}

test("getDocumentForSignature não devolve CPF, telefone nem nome do responsável", () => {
  const iface = sliceFn(ACTIONS, "export interface DocumentSignatureData", "/**\n * Documento de demonstração");
  const fn = sliceFn(ACTIONS, "export async function getDocumentForSignature", "type AdminClient");
  for (const field of ["guardianCpf", "guardianPhone", "guardianName"]) {
    assert.ok(!iface.includes(field), `interface expõe ${field}`);
    assert.ok(!fn.includes(field), `action devolve ${field}`);
  }
  assert.ok(!/from\("guardians"\)/.test(fn), "a leitura pública nem deve consultar guardians");
});

test("documento já assinado: leitura pública não devolve nome, CPF nem OTP, e o e-mail sai mascarado", () => {
  const iface = sliceFn(ACTIONS, "export interface DocumentSignatureData", "/**\n * Documento de demonstração");
  const fn = sliceFn(ACTIONS, "export async function getDocumentForSignature", "type AdminClient");
  assert.ok(!/signerName|signerCpf/.test(iface));
  assert.ok(!/signature\.signer_(name|cpf|phone)/.test(fn));
  assert.ok(!fn.includes("otp_code_used"), "a leitura pública não pode devolver o OTP gravado");
  assert.ok(fn.includes("maskEmail(signature.email_sent_to)"));
  assert.ok(fn.includes("signatureValidationCode(signature.document_hash)"));
});

test("o OTP digitado nunca é gravado nem vira código de validação", () => {
  assert.ok(!/otp_code_used:\s*cleanCode/.test(ACTIONS));
  assert.ok(/otp_code_used:\s*validationCode/.test(ACTIONS));
  assert.ok(!ACTIONS.includes("OTP-FA-"));
  assert.ok(!/otpCode:\s*cleanCode/.test(ACTIONS), "comprovante em PDF não recebe o OTP");
});

test("a leitura pública devolve o nome do paciente abreviado, o comprovante leva o completo", () => {
  const fn = sliceFn(ACTIONS, "export async function getDocumentForSignature", "type AdminClient");
  assert.ok(fn.includes("maskPersonName(patient?.full_name)"));
  assert.ok(!/patientName:\s*patient\?\.full_name/.test(fn));
  assert.ok(!/buildDocumentContent\(doc\.category,\s*patient\?\.full_name/.test(fn));
  const receipt = sliceFn(ACTIONS, "async function attachSignatureReceipt", "Envia cópia do documento assinado");
  assert.ok(receipt.includes("buildDocumentContent(category, patient.full_name"));
});

test("maskPersonName", () => {
  assert.equal(maskPersonName("Gabriel Santos Silva"), "Gabriel S. S.");
  assert.equal(maskPersonName("Maria da Silva"), "Maria S.");
  assert.equal(maskPersonName("  Ana  "), "Ana");
  assert.equal(maskPersonName(null), "");
});

test("signatureValidationCode deriva só do hash", () => {
  assert.equal(signatureValidationCode("abcdef0123456789ffff"), "FA-ABCDEF012345");
});

test("a página não pré-preenche dados do cadastro e só mostra CPF mascarado", () => {
  assert.ok(!/guardian(Cpf|Phone|Name)/.test(PAGE));
  assert.ok(PAGE.includes("maskCpf(signerCpf)"));
  assert.ok(!/CPF: \{signerCpf\}/.test(PAGE));
});

test("a conferência do telefone/CPF continua no servidor", () => {
  assert.ok(ACTIONS.includes("findGuardianByPhone"));
  assert.ok(ACTIONS.includes("signerCpfMatches"));
});

test("maskCpf", () => {
  assert.equal(maskCpf("123.456.789-00"), "***.456.789-**");
  assert.equal(maskCpf("12345678900"), "***.456.789-**");
  assert.equal(maskCpf(null), "***.***.***-**");
  assert.equal(maskCpf("123"), "***.***.***-**");
});

test("maskPhone", () => {
  assert.equal(maskPhone("11999998888"), "(11) *****-8888");
  assert.equal(maskPhone("+55 (11) 99999-8888"), "(11) *****-8888");
  assert.equal(maskPhone("(11) 3333-4444"), "(11) *****-4444");
  assert.equal(maskPhone(""), "(**) *****-****");
});
