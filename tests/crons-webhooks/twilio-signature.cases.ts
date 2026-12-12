// Assinatura REAL do Twilio (lib/twilio isValidTwilioSignature + twilio.validateRequest) nas rotas de webhook.
// So o que fica depois da assinatura (fila, processamento, banco) e mockado.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import twilio from "twilio";
import { installMocks, state, callsOf, resetState, fake, captureConsole, restoreConsole } from "../helpers/crons-webhooks-mocks.ts";

// Mocka tudo, menos @/lib/twilio: a validacao de assinatura roda de verdade.
installMocks(["@/lib/twilio"]);

const TOKEN = "token-de-teste-twilio";
const ENV_KEYS = ["TWILIO_AUTH_TOKEN", "TWILIO_WEBHOOK_URL", "TWILIO_SKIP_SIGNATURE_VALIDATION", "NODE_ENV"];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.TWILIO_AUTH_TOKEN = TOKEN;
  resetState();
  captureConsole();
});
afterEach(() => {
  restoreConsole();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
after(() => mock.reset());

const FORM = "application/x-www-form-urlencoded";
const sign = (url: string, params: Record<string, string>, token = TOKEN) => twilio.getExpectedTwilioSignature(token, url, params);
function signed(url: string, params: Record<string, string>, extraHeaders: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: "POST",
    body: new URLSearchParams(params).toString(),
    headers: { "content-type": FORM, "x-twilio-signature": sign(url, params), ...extraHeaders },
  });
}

const INBOUND = "https://sistema.test/api/webhooks/twilio";
const STATUS = "https://sistema.test/api/webhooks/twilio/status";
const params = { From: "whatsapp:+5511999998888", To: "whatsapp:+551130000000", Body: "Oi", MessageSid: "SM1", NumMedia: "0" };

// ---------------------------------------------------------------- isValidTwilioSignature

test("assinatura: valida com token, URL e parametros exatos", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  assert.equal(isValidTwilioSignature(signed(INBOUND, params), params), true);
});

test("assinatura: parametro alterado, parametro extra, token errado ou URL diferente invalidam", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  const req = signed(INBOUND, params);
  assert.equal(isValidTwilioSignature(req, { ...params, Body: "adulterado" }), false);
  assert.equal(isValidTwilioSignature(req, { ...params, Extra: "x" }), false);
  process.env.TWILIO_AUTH_TOKEN = "outro-token";
  assert.equal(isValidTwilioSignature(req, params), false);
  process.env.TWILIO_AUTH_TOKEN = TOKEN;
  const otherUrl = new NextRequest("https://sistema.test/api/outra", { method: "POST", headers: { "x-twilio-signature": sign(INBOUND, params) } });
  assert.equal(isValidTwilioSignature(otherUrl, params), false);
});

test("assinatura: sem header ou sem TWILIO_AUTH_TOKEN falha fechada", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  const noHeader = new NextRequest(INBOUND, { method: "POST" });
  assert.equal(isValidTwilioSignature(noHeader, params), false);
  delete process.env.TWILIO_AUTH_TOKEN;
  assert.equal(isValidTwilioSignature(signed(INBOUND, params), params), false);
});

test("assinatura: TWILIO_WEBHOOK_URL substitui a URL da requisicao (proxy/dominio publico)", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  process.env.TWILIO_WEBHOOK_URL = "https://publico.test/hook";
  const signedForPublic = new NextRequest(INBOUND, { method: "POST", headers: { "x-twilio-signature": sign("https://publico.test/hook", params) } });
  assert.equal(isValidTwilioSignature(signedForPublic, params), true);
  const signedForReqUrl = new NextRequest(INBOUND, { method: "POST", headers: { "x-twilio-signature": sign(INBOUND, params) } });
  assert.equal(isValidTwilioSignature(signedForReqUrl, params), false);
});

test("assinatura: TWILIO_SKIP_SIGNATURE_VALIDATION=true libera fora de producao (mesmo sem token e sem header)", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  process.env.TWILIO_SKIP_SIGNATURE_VALIDATION = "true";
  delete process.env.TWILIO_AUTH_TOKEN;
  process.env.NODE_ENV = "development";
  assert.equal(isValidTwilioSignature(new NextRequest(INBOUND, { method: "POST" }), params), true);
  process.env.NODE_ENV = "test";
  assert.equal(isValidTwilioSignature(new NextRequest(INBOUND, { method: "POST" }), params), true);
});

test("assinatura: em producao o skip e ignorado, loga e valida normalmente", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  process.env.TWILIO_SKIP_SIGNATURE_VALIDATION = "true";
  process.env.NODE_ENV = "production";
  assert.equal(isValidTwilioSignature(new NextRequest(INBOUND, { method: "POST" }), params), false);
  assert.equal(isValidTwilioSignature(signed(INBOUND, params), params), true);
  assert.equal(state.logs.filter((l) => l[0] === "error").length, 2);
});

test("assinatura: so o valor literal 'true' liga o skip", async () => {
  const { isValidTwilioSignature } = await import("@/lib/twilio");
  for (const v of ["1", "TRUE", "yes", ""]) {
    process.env.TWILIO_SKIP_SIGNATURE_VALIDATION = v;
    assert.equal(isValidTwilioSignature(new NextRequest(INBOUND, { method: "POST" }), params), false, v);
  }
});

// ---------------------------------------------------------------- rotas com assinatura real

test("webhook inbound: corpo assinado de verdade passa (200) e e processado", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(signed(INBOUND, params));
  assert.equal(res.status, 200);
  assert.equal(callsOf("processInboundTwilioMessage").length, 1);
});

test("webhook inbound: sem assinatura, assinatura de outro corpo ou token errado dao 403 e nada e processado", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const body = new URLSearchParams(params).toString();
  const noSig = new NextRequest(INBOUND, { method: "POST", body, headers: { "content-type": FORM } });
  assert.equal((await POST(noSig)).status, 403);
  const otherBody = new NextRequest(INBOUND, { method: "POST", body, headers: { "content-type": FORM, "x-twilio-signature": sign(INBOUND, { ...params, Body: "outro" }) } });
  assert.equal((await POST(otherBody)).status, 403);
  const wrongToken = new NextRequest(INBOUND, { method: "POST", body, headers: { "content-type": FORM, "x-twilio-signature": sign(INBOUND, params, "token-errado") } });
  assert.equal((await POST(wrongToken)).status, 403);
  assert.equal(callsOf("enqueueInbound").length, 0);
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});

test("webhook inbound: PINADO: corpo JSON e assinado so pela URL (dicionario vazio), entao qualquer JSON com a assinatura da URL passa", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const req = new NextRequest(INBOUND, {
    method: "POST",
    body: JSON.stringify({ From: "+5511", Body: "forjado", MessageSid: "SMF" }),
    headers: { "content-type": "application/json", "x-twilio-signature": sign(INBOUND, {}) },
  });
  const res = await POST(req);
  assert.equal(res.status, 200);
  assert.equal((callsOf("processInboundTwilioMessage")[0].args[0] as { body: string }).body, "forjado");
});

test("webhook de status: assinado atualiza a mensagem; sem assinatura da 403 e nao toca no banco", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const statusParams = { MessageSid: "SM9", MessageStatus: "delivered" };
  const ok = await POST(signed(STATUS, statusParams));
  assert.equal(ok.status, 200);
  assert.equal(fake.of("messages", "update").length, 1);
  fake.reset();
  const bad = await POST(new NextRequest(STATUS, { method: "POST", body: new URLSearchParams(statusParams).toString(), headers: { "content-type": FORM } }));
  assert.equal(bad.status, 403);
  assert.equal(fake.calls.length, 0);
});

test("voz: twiml GET e assinado so pela URL; sem assinatura da 403", async () => {
  const { GET } = await import("@/app/api/twilio/voice/twiml/route");
  const url = "https://sistema.test/api/twilio/voice/twiml?patientName=Ana&time=9h";
  const ok = await GET(new NextRequest(url, { headers: { "x-twilio-signature": sign(url, {}) } }));
  assert.equal(ok.status, 200);
  const bad = await GET(new NextRequest(url));
  assert.equal(bad.status, 403);
});
