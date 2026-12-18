import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIRM_CODE_BUCKET_MS, issueConfirmCode, verifyConfirmCode } from "../lib/mcp/confirm-code.ts";

const SECRET = "s".repeat(40);
const TOOL = "clinica_cobrar_documento_whatsapp";
const PAYLOAD = { paciente: "Ana Souza", documento: "laudo_medico" };
const T0 = 1_797_360_000_000; // instante fixo; o balde é Math.floor(T0 / 5 min)

test("ida e volta: código de 8 hex minúsculos confere", () => {
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, T0);
  assert.match(code, /^[0-9a-f]{8}$/);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, PAYLOAD, T0), true);
  assert.equal(issueConfirmCode(SECRET, TOOL, PAYLOAD, T0), code); // determinístico no mesmo balde
});

test("payload alterado invalida o código", () => {
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, T0);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, { ...PAYLOAD, documento: "carteirinha" }, T0), false);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, { ...PAYLOAD, paciente: "Pedro" }, T0), false);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, { ...PAYLOAD, extra: 1 }, T0), false);
});

test("ordem das chaves e campos undefined não mudam o código (inclusive aninhados)", () => {
  const a = { paciente: "Ana", documento: "laudo_medico", extra: { x: 1, y: [1, { b: 2, a: 1 }] } };
  const b = { extra: { y: [1, { a: 1, b: 2 }], x: 1 }, documento: "laudo_medico", paciente: "Ana", ignorado: undefined };
  const code = issueConfirmCode(SECRET, TOOL, a, T0);
  assert.equal(issueConfirmCode(SECRET, TOOL, b, T0), code);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, b, T0), true);
});

test("ferramenta ou segredo diferente invalida o código", () => {
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, T0);
  assert.equal(verifyConfirmCode(SECRET, code, "clinica_avisar_guia_acabando", PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode("o".repeat(40), code, TOOL, PAYLOAD, T0), false);
});

test("expiração por balde: vale no balde atual e no seguinte, não no terceiro", () => {
  const bucketStart = Math.floor(T0 / CONFIRM_CODE_BUCKET_MS) * CONFIRM_CODE_BUCKET_MS;
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, bucketStart);
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, PAYLOAD, bucketStart + CONFIRM_CODE_BUCKET_MS - 1), true); // mesmo balde
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, PAYLOAD, bucketStart + CONFIRM_CODE_BUCKET_MS), true); // balde seguinte (anterior = emissão)
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, PAYLOAD, bucketStart + 2 * CONFIRM_CODE_BUCKET_MS), false); // 2 baldes depois
  assert.equal(verifyConfirmCode(SECRET, code, TOOL, PAYLOAD, bucketStart + 10 * CONFIRM_CODE_BUCKET_MS), false);
});

test("segredo ausente ou curto: issue lança erro em português e verify falha fechado", () => {
  assert.throws(() => issueConfirmCode("curto", TOOL, PAYLOAD, T0), /Segredo do MCP de envio ausente ou curto/);
  assert.throws(() => issueConfirmCode("", TOOL, PAYLOAD, T0), /Segredo do MCP de envio ausente ou curto/);
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, T0);
  assert.equal(verifyConfirmCode("curto", code, TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode("", code, TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode("x".repeat(31), code, TOOL, PAYLOAD, T0), false);
});

test("código malformado é recusado; maiúsculas e espaços nas pontas são normalizados", () => {
  const code = issueConfirmCode(SECRET, TOOL, PAYLOAD, T0);
  assert.equal(verifyConfirmCode(SECRET, `  ${code.toUpperCase()}\n`, TOOL, PAYLOAD, T0), true);
  assert.equal(verifyConfirmCode(SECRET, "", TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode(SECRET, code.slice(0, 7), TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode(SECRET, `${code}0`, TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode(SECRET, "zzzzzzzz", TOOL, PAYLOAD, T0), false);
  assert.equal(verifyConfirmCode(SECRET, code.slice(0, 4) + " " + code.slice(4), TOOL, PAYLOAD, T0), false); // espaço no meio não é normalizado
  assert.equal(verifyConfirmCode(SECRET, undefined as unknown as string, TOOL, PAYLOAD, T0), false);
});
