// tests/signature-pii-static.test.ts
//
// /assinar/[documentId] não tem sessão: a action de leitura é pública. Ela não pode devolver CPF,
// telefone nem nome do responsável (LGPD); o usuário digita telefone e CPF e o servidor confere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { maskCpf, maskPhone } from "../lib/pii-mask.ts";

const ACTIONS = readFileSync("app/assinar/[documentId]/signature-actions.ts", "utf8");
const PAGE = readFileSync("app/assinar/[documentId]/page.tsx", "utf8");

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

test("CPF do comprovante já assinado sai mascarado", () => {
  const fn = sliceFn(ACTIONS, "export async function getDocumentForSignature", "type AdminClient");
  assert.ok(fn.includes("maskCpf(signature.signer_cpf)"));
  assert.ok(!/signerCpf:\s*signature\.signer_cpf/.test(fn));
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
