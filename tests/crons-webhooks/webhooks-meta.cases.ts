// Webhook da Cloud API da Meta (/api/webhooks/whatsapp): verificação, assinatura, mensagens, status e ecos.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { installMocks, state, callsOf, resetState, captureConsole, restoreConsole } from "../helpers/crons-webhooks-mocks.ts";

const echoes: unknown[] = [];
installMocks();
mock.module("@/lib/whatsapp/phone-echo", { namedExports: { recordPhoneEcho: async (e: unknown) => void echoes.push(e) } });
const statuses: unknown[][] = [];
mock.module("@/lib/whatsapp/delivery-status", { namedExports: { applyDeliveryStatus: async (...a: unknown[]) => (statuses.push(a), "updated") } });

const URL_ = "http://x/api/webhooks/whatsapp";
const ENV = { META_APP_SECRET: "segredo", META_VERIFY_TOKEN: "verifica", META_PHONE_NUMBER_ID: "PN1", WHATSAPP_PROVIDER: "meta" };

beforeEach(() => {
  resetState();
  captureConsole();
  echoes.length = 0;
  statuses.length = 0;
  Object.assign(process.env, ENV);
});
afterEach(() => {
  restoreConsole();
  for (const k of Object.keys(ENV)) delete process.env[k];
});
after(() => mock.reset());

const event = (value: object) => ({ entry: [{ changes: [{ value: { metadata: { display_phone_number: "559130000000", phone_number_id: "PN1" }, ...value } }] }] });
const text = (id: string) => ({ id, from: "559188887777", type: "text", text: { body: "Oi" } });
async function send(payload: unknown, secret = "segredo") {
  const { POST } = await import("@/app/api/webhooks/whatsapp/route");
  const body = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return POST(new NextRequest(URL_, { method: "POST", body, headers: { "x-hub-signature-256": signature } }));
}

test("GET devolve o desafio só com o token certo", async () => {
  const { GET } = await import("@/app/api/webhooks/whatsapp/route");
  const get = (token: string) => GET(new NextRequest(`${URL_}?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`));
  const ok = await get("verifica");
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "42");
  assert.equal((await get("errado")).status, 403);
  delete process.env.META_VERIFY_TOKEN;
  assert.equal((await get("")).status, 403);
});

test("assinatura inválida: 403 e nada processado", async () => {
  assert.equal((await send(event({ messages: [text("w1")] }), "outro")).status, 403);
  assert.equal(callsOf("enqueueInbound").length, 0);
});

test("mensagens: cada uma passa pela fila e pelo processamento", async () => {
  assert.equal((await send(event({ messages: [text("w1"), text("w2")] }))).status, 200);
  assert.deepEqual(callsOf("processInboundTwilioMessage").map((c) => (c.args[0] as { messageSid: string }).messageSid), ["w1", "w2"]);
  assert.deepEqual(callsOf("markInbound").map((c) => c.args), [["w1", "done"], ["w2", "done"]]);
});

test("falha ao processar: volta para a fila; sem fila, 500 para a Meta reenviar", async () => {
  state.impl.processInboundTwilioMessage = async () => {
    throw new Error("banco fora");
  };
  assert.equal((await send(event({ messages: [text("w1")] }))).status, 200);
  assert.equal(callsOf("markInbound")[0].args[1], "pending");
  state.impl.enqueueInbound = async () => null;
  assert.equal((await send(event({ messages: [text("w1")] }))).status, 500);
});

test("com a Twilio ativa, a mensagem é descartada com 200 (sem reenvio da Meta na virada)", async () => {
  delete process.env.WHATSAPP_PROVIDER;
  assert.equal((await send(event({ messages: [text("w1")] }))).status, 200);
  assert.equal(callsOf("enqueueInbound").length, 0);
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});

test("status e eco do celular são gravados", async () => {
  const eco = { id: "e1", from: "559130000000", to: "559188887777", type: "text", text: { body: "Bom dia" } };
  assert.equal((await send(event({ statuses: [{ id: "w9", status: "delivered" }], message_echoes: [eco] }))).status, 200);
  assert.deepEqual(statuses, [["w9", "delivered", ""]]);
  assert.equal((echoes[0] as { phone: string }).phone, "+559188887777");
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});
