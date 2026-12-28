// Webhook inbound (/api/webhooks/twilio) e de status (/api/webhooks/twilio/status): parsers de corpo,
// assinatura, status HTTP exato em cada caminho e o que e gravado.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMocks, state, callsOf, resetState, fake, captureConsole, restoreConsole } from "../helpers/crons-webhooks-mocks.ts";

installMocks();

const NOW = new Date("2026-09-15T15:00:00.000Z");
const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?>\n<Response></Response>`;

beforeEach(() => {
  resetState();
  captureConsole();
  mock.timers.enable({ apis: ["Date"], now: NOW });
});
afterEach(() => {
  mock.timers.reset();
  restoreConsole();
});
after(() => mock.reset());

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const post = (url: string, body: string, contentType: string | null, headers: Record<string, string> = {}) =>
  new NextRequest(url, { method: "POST", body, headers: { ...(contentType ? { "content-type": contentType } : {}), ...headers } });
const FORM = "application/x-www-form-urlencoded";
const INBOUND = "http://x/api/webhooks/twilio";
const STATUS = "http://x/api/webhooks/twilio/status";
const errorLogs = () => state.logs.filter((l) => l[0] === "error");

const baseFields = { From: "whatsapp:+5511999998888", To: "whatsapp:+551130000000", Body: "Oi, quero agendar", MessageSid: "SM123", NumMedia: "0" };

// ---------------------------------------------------------------- inbound: GET

test("inbound GET: health check 200 com status, servico e horario", async () => {
  const { GET } = await import("@/app/api/webhooks/twilio/route");
  const res = await GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    status: "Twilio Webhook Ativo",
    service: "Chatbot de Planos de Saúde & Atendimento Automatizado",
    timestamp: NOW.toISOString(),
  });
});

// ---------------------------------------------------------------- inbound: form-urlencoded

test("inbound form: 200 com TwiML vazio, content-type xml, payload completo enfileirado e processado", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form({ ...baseFields, ButtonPayload: "btn_sim", ListId: "item_3" }), FORM));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/xml; charset=utf-8");
  assert.equal(await res.text(), EMPTY_TWIML);

  const expected = {
    from: "whatsapp:+5511999998888",
    to: "whatsapp:+551130000000",
    body: "Oi, quero agendar",
    messageSid: "SM123",
    mediaUrl0: "",
    mediaContentType0: "",
    media: [],
    buttonPayload: "btn_sim",
    listId: "item_3",
  };
  assert.deepEqual(callsOf("enqueueInbound")[0].args, [expected, "app"]);
  assert.deepEqual(callsOf("processInboundTwilioMessage")[0].args, [expected]);
  assert.deepEqual(callsOf("markInbound")[0].args, ["SM123", "done"]);
});

test("inbound form: ordem validar assinatura, enfileirar, processar, marcar done", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form(baseFields), FORM));
  assert.deepEqual(state.calls.map((c) => c.name), ["isValidTwilioSignature", "enqueueInbound", "processInboundTwilioMessage", "markInbound"]);
});

test("inbound form: a assinatura e validada com TODOS os campos do corpo, no dicionario cru", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form({ ...baseFields, ProfileName: "Maria", Extra: "x" }), FORM));
  const [req, params] = callsOf("isValidTwilioSignature")[0].args as [NextRequest, Record<string, string>];
  assert.equal(req.url, INBOUND);
  assert.deepEqual(params, { ...baseFields, ProfileName: "Maria", Extra: "x" });
});

test("inbound form: sem MessageSid usa SmsSid; campos ausentes viram string vazia; buttonPayload/listId vazios viram undefined", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form({ SmsSid: "SMS9", ButtonPayload: "", ListId: "" }), FORM));
  const payload = callsOf("enqueueInbound")[0].args[0] as Record<string, unknown>;
  assert.equal(payload.messageSid, "SMS9");
  assert.equal(payload.from, "");
  assert.equal(payload.body, "");
  assert.equal(payload.buttonPayload, undefined);
  assert.equal(payload.listId, undefined);
});

test("inbound form: MessageSid tem prioridade sobre SmsSid", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form({ MessageSid: "SM_A", SmsSid: "SM_B" }), FORM));
  assert.equal((callsOf("enqueueInbound")[0].args[0] as { messageSid: string }).messageSid, "SM_A");
});

test("inbound form: anexos (NumMedia, MediaUrl{i}, MediaContentType{i}) viram media[], pulando URLs vazias", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(
    post(
      INBOUND,
      form({ ...baseFields, NumMedia: "3", MediaUrl0: "https://m/0", MediaContentType0: "image/jpeg", MediaUrl1: "", MediaUrl2: "https://m/2" }),
      FORM,
    ),
  );
  const payload = callsOf("enqueueInbound")[0].args[0] as Record<string, unknown>;
  assert.equal(payload.mediaUrl0, "https://m/0");
  assert.equal(payload.mediaContentType0, "image/jpeg");
  assert.deepEqual(payload.media, [
    { url: "https://m/0", contentType: "image/jpeg" },
    { url: "https://m/2", contentType: undefined },
  ]);
});

test("inbound form: NumMedia invalido ou ausente vira zero anexos mesmo com MediaUrl0 presente", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form({ ...baseFields, NumMedia: "abc", MediaUrl0: "https://m/0" }), FORM));
  const payload = callsOf("enqueueInbound")[0].args[0] as Record<string, unknown>;
  assert.deepEqual(payload.media, []);
  assert.equal(payload.mediaUrl0, "https://m/0");
});

test("inbound: assinatura invalida responde 403 e NAO enfileira nem processa", async () => {
  state.impl.isValidTwilioSignature = () => false;
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form(baseFields), FORM));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { success: false, error: "Assinatura inválida." });
  assert.equal(callsOf("enqueueInbound").length, 0);
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
  assert.equal(errorLogs().length, 1);
});

test("inbound com a Meta ativa: WhatsApp so entra na fila (sem fila, 400 para o fallback), SMS segue normal", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  process.env.WHATSAPP_PROVIDER = "meta";
  try {
    const post = (From: string) =>
      POST(new NextRequest("http://x/api/webhooks/twilio", { method: "POST", body: new URLSearchParams({ From, Body: "Oi", MessageSid: "SM1" }) }));
    assert.equal((await post("whatsapp:+559188887777")).status, 200);
    assert.equal(callsOf("enqueueInbound").length, 1);
    assert.equal(callsOf("markInbound").length, 0);
    assert.equal(callsOf("processInboundTwilioMessage").length, 0);
    assert.equal((await post("+559188887777")).status, 200);
    assert.equal(callsOf("processInboundTwilioMessage").length, 1);
    state.impl.enqueueInbound = async () => null;
    assert.equal((await post("whatsapp:+559188887777")).status, 400);
    assert.equal(callsOf("processInboundTwilioMessage").length, 1);
  } finally {
    delete process.env.WHATSAPP_PROVIDER;
  }
});

test("inbound: o log nao carrega PII (telefone mascarado, corpo so pelo tamanho)", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, form(baseFields), FORM));
  const text = JSON.stringify(state.logs);
  assert.ok(text.includes("***8888"));
  assert.ok(text.includes("BodyLen: 17"));
  assert.ok(!text.includes("5511999998888"));
  assert.ok(!text.includes("quero agendar"));
});

// ---------------------------------------------------------------- inbound: fila e erro

test("inbound: falha ao processar COM fila volta a linha para pending e ainda responde 200 TwiML vazio", async () => {
  const boom = new Error("gemini fora");
  state.impl.processInboundTwilioMessage = async () => {
    throw boom;
  };
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form(baseFields), FORM));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), EMPTY_TWIML);
  assert.deepEqual(callsOf("markInbound").map((c) => c.args.slice(0, 2)), [["SM123", "pending"]]);
  assert.equal(callsOf("markInbound")[0].args[2], boom);
  assert.equal(errorLogs().length, 1);
});

test("inbound: sem fila (enqueue devolve null) processa direto e nao marca nada", async () => {
  state.impl.enqueueInbound = async () => null;
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form(baseFields), FORM));
  assert.equal(res.status, 200);
  assert.equal(callsOf("processInboundTwilioMessage").length, 1);
  assert.equal(callsOf("markInbound").length, 0);
});

test("inbound: sem fila E processamento falhando responde 400 (a Twilio cai no fallback) e nao marca", async () => {
  state.impl.enqueueInbound = async () => null;
  state.impl.processInboundTwilioMessage = async () => {
    throw new Error("x");
  };
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form(baseFields), FORM));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno no webhook Twilio" });
  assert.equal(callsOf("markInbound").length, 0);
});

test("inbound: excecao ao enfileirar tambem vira 400 e nada e processado", async () => {
  state.impl.enqueueInbound = async () => {
    throw new Error("db");
  };
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form(baseFields), FORM));
  assert.equal(res.status, 400);
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});

// ---------------------------------------------------------------- inbound: JSON e outros formatos

test("inbound JSON: aceita chaves maiusculas ou minusculas, message como corpo, e valida assinatura com dicionario VAZIO (PINADO: JSON nunca assina de verdade)", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(
    post(INBOUND, JSON.stringify({ from: "+5511", to: "+55", message: "texto", MessageSid: "SMJ", mediaUrl0: "https://m/0", mediaContentType0: "audio/ogg", NumMedia: 1, MediaUrl0: "https://m/0" }), "application/json"),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], {});
  const payload = callsOf("enqueueInbound")[0].args[0] as Record<string, unknown>;
  assert.deepEqual(payload, {
    from: "+5511",
    to: "+55",
    body: "texto",
    messageSid: "SMJ",
    mediaUrl0: "https://m/0",
    mediaContentType0: "audio/ogg",
    media: [{ url: "https://m/0", contentType: undefined }],
    buttonPayload: undefined,
    listId: undefined,
  });
});

test("inbound JSON: Body tem prioridade sobre body e message; json sem SmsSid em minuscula nao pega messageSid", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  await POST(post(INBOUND, JSON.stringify({ Body: "A", body: "B", message: "C", messageSid: "minuscula" }), "application/json"));
  const payload = callsOf("enqueueInbound")[0].args[0] as Record<string, unknown>;
  assert.equal(payload.body, "A");
  assert.equal(payload.messageSid, "");
});

test("inbound JSON invalido responde 400", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, "{nao e json", "application/json"));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno no webhook Twilio" });
  assert.equal(callsOf("isValidTwilioSignature").length, 0);
});

test("inbound texto puro (text/plain): PINADO: o fallback de URLSearchParams e codigo morto, formData() ja consumiu o corpo e a rota responde 400", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form({ ...baseFields, ButtonPayload: "b" }), "text/plain"));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno no webhook Twilio" });
  assert.equal(callsOf("isValidTwilioSignature").length, 0);
  assert.equal(callsOf("enqueueInbound").length, 0);
});

test("inbound sem content-type: PINADO: tambem responde 400 pelo mesmo motivo", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form({ From: "+55", MessageSid: "SMX" }), null));
  assert.equal(res.status, 400);
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});

test("inbound multipart/form-data cai no ramo generico e le os campos", async () => {
  const fd = new FormData();
  fd.set("From", "+5599");
  fd.set("MessageSid", "SMM");
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(new NextRequest(INBOUND, { method: "POST", body: fd }));
  assert.equal(res.status, 200);
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], { From: "+5599", MessageSid: "SMM" });
});

test("inbound sem MessageSid: nao ha chave de fila, processa direto e responde 200", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/route");
  const res = await POST(post(INBOUND, form({ From: "+55", Body: "x" }), FORM));
  assert.equal(res.status, 200);
  assert.equal(callsOf("processInboundTwilioMessage").length, 1);
  assert.equal(callsOf("markInbound").length, 0);
});

// ---------------------------------------------------------------- status: parsing e assinatura

const statusFields = { MessageSid: "SM1", MessageStatus: "delivered" };

test("status: callback entregue atualiza delivery_status e error_code null, responde 200 {success:true}", async () => {
  fake.script("messages", "select", { data: { delivery_status: "sent" } });
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form(statusFields), FORM));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true });
  const upd = fake.of("messages", "update")[0];
  assert.deepEqual(upd.payload, { delivery_status: "delivered", error_code: null });
  assert.deepEqual(upd.filters, [["eq", "twilio_sid", "SM1"]]);
  const sel = fake.of("messages", "select")[0];
  assert.equal(sel.columns, "delivery_status");
  assert.deepEqual(sel.filters, [["eq", "twilio_sid", "SM1"]]);
  assert.equal(sel.terminal, "maybeSingle");
  assert.ok(fake.calls.indexOf(sel) < fake.calls.indexOf(upd));
});

test("status: assinatura validada com todos os campos; invalida responde 403 sem tocar no banco", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  await POST(post(STATUS, form({ ...statusFields, ErrorCode: "", To: "whatsapp:+55" }), FORM));
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], { ...statusFields, ErrorCode: "", To: "whatsapp:+55" });

  resetState();
  captureConsole();
  state.impl.isValidTwilioSignature = () => false;
  const res = await POST(post(STATUS, form(statusFields), FORM));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { success: false, error: "Assinatura inválida." });
  assert.equal(state.adminCreated, 0);
  assert.equal(fake.calls.length, 0);
});

test("status: sem MessageSid responde 400 'MessageSid ausente.' (depois de validar a assinatura) e nao grava", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form({ MessageStatus: "sent" }), FORM));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { success: false, error: "MessageSid ausente." });
  assert.equal(callsOf("isValidTwilioSignature").length, 1);
  assert.equal(fake.calls.length, 0);
});

test("status: assinatura invalida tem precedencia sobre MessageSid ausente (403, nao 400)", async () => {
  state.impl.isValidTwilioSignature = () => false;
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form({ MessageStatus: "sent" }), FORM));
  assert.equal(res.status, 403);
});

test("status: usa SmsSid quando nao ha MessageSid", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  await POST(post(STATUS, form({ SmsSid: "SMS7", MessageStatus: "sent" }), FORM));
  assert.deepEqual(fake.of("messages", "update")[0].filters, [["eq", "twilio_sid", "SMS7"]]);
});

test("status: corpo em texto puro (reenvio manual) e lido via URLSearchParams", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form({ MessageSid: "SMT", MessageStatus: "read", ErrorCode: "" }), "text/plain"));
  assert.equal(res.status, 200);
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], { MessageSid: "SMT", MessageStatus: "read", ErrorCode: "" });
  assert.deepEqual(fake.of("messages", "update")[0].payload, { delivery_status: "read", error_code: null });
});

// ---------------------------------------------------------------- status: mapeamento e regressao

test("status: failed e undelivered sao gravados como 'failed' com o ErrorCode", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  await POST(post(STATUS, form({ MessageSid: "S1", MessageStatus: "undelivered", ErrorCode: "63016" }), FORM));
  await POST(post(STATUS, form({ MessageSid: "S2", MessageStatus: "failed", ErrorCode: "30008" }), FORM));
  const updates = fake.of("messages", "update").map((c) => c.payload);
  assert.deepEqual(updates, [
    { delivery_status: "failed", error_code: "63016" },
    { delivery_status: "failed", error_code: "30008" },
  ]);
});

test("status: callback atrasado nao regride o status ja registrado (skipped status_regression, sem update)", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const cases: [string, string][] = [
    ["read", "delivered"],
    ["read", "sent"],
    ["delivered", "queued"],
    ["failed", "delivered"],
    ["failed", "read"],
  ];
  for (const [existing, incoming] of cases) {
    fake.reset();
    fake.script("messages", "select", { data: { delivery_status: existing } });
    const res = await POST(post(STATUS, form({ MessageSid: "S", MessageStatus: incoming }), FORM));
    assert.equal(res.status, 200, `${existing} <- ${incoming}`);
    assert.deepEqual(await res.json(), { success: true, skipped: "status_regression" }, `${existing} <- ${incoming}`);
    assert.equal(fake.of("messages", "update").length, 0, `${existing} <- ${incoming}`);
  }
});

test("status: avancos e repeticoes do mesmo nivel atualizam", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const cases: [string, string][] = [
    ["queued", "sent"],
    ["sent", "delivered"],
    ["delivered", "read"],
    ["delivered", "delivered"],
    ["sent", "failed"],
    ["failed", "undelivered"],
    ["delivered", "failed"],
  ];
  for (const [existing, incoming] of cases) {
    fake.reset();
    fake.script("messages", "select", { data: { delivery_status: existing } });
    const res = await POST(post(STATUS, form({ MessageSid: "S", MessageStatus: incoming }), FORM));
    assert.deepEqual(await res.json(), { success: true }, `${existing} <- ${incoming}`);
    assert.equal(fake.of("messages", "update").length, 1, `${existing} <- ${incoming}`);
  }
});

test("status: mensagem sem linha ou sem status registrado atualiza mesmo assim", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  await POST(post(STATUS, form(statusFields), FORM));
  fake.reset();
  fake.script("messages", "select", { data: { delivery_status: null } });
  await POST(post(STATUS, form(statusFields), FORM));
  assert.equal(fake.of("messages", "update").length, 1);
});

test("status: status desconhecido do Twilio (ex.: 'accepted') regride se ja havia status conhecido (PINADO) e grava se nao havia", async () => {
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  fake.script("messages", "select", { data: { delivery_status: "sent" } });
  let res = await POST(post(STATUS, form({ MessageSid: "S", MessageStatus: "accepted" }), FORM));
  assert.deepEqual(await res.json(), { success: true, skipped: "status_regression" });
  fake.reset();
  fake.script("messages", "select", { data: null });
  res = await POST(post(STATUS, form({ MessageSid: "S", MessageStatus: "accepted" }), FORM));
  assert.deepEqual(await res.json(), { success: true });
  assert.deepEqual(fake.of("messages", "update")[0].payload, { delivery_status: "accepted", error_code: null });
});

test("status: erro ao ler o status atual so loga e a atualizacao segue", async () => {
  fake.script("messages", "select", { error: { message: "x" } });
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form(statusFields), FORM));
  assert.deepEqual(await res.json(), { success: true });
  assert.equal(fake.of("messages", "update").length, 1);
  assert.equal(errorLogs().length, 1);
});

test("status: erro no UPDATE so loga e responde 200 success:true (PINADO: Twilio nao reentrega)", async () => {
  fake.script("messages", "update", { error: { message: "db" } });
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form(statusFields), FORM));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true });
  assert.equal(errorLogs().length, 1);
});

test("status: excecao inesperada responde 500 {success:false,error:'Erro interno'}", async () => {
  fake.script("messages", "select", () => {
    throw new Error("db caiu");
  });
  const { POST } = await import("@/app/api/webhooks/twilio/status/route");
  const res = await POST(post(STATUS, form(statusFields), FORM));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno" });
});
