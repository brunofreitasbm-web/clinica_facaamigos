// Caracterização do passo 0 do roteador (lib/twilio.ts): opt-out, resolução de
// conversa, gravação da mensagem recebida, dedupe por SID e fail-closed.
import { test, mock, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { arrange, harness, loadRouter, resetHarness, invokedNames, NOW_MS, NOW_ISO } from "./helpers/twilio-router-harness.ts";

const { handleTwilioIncomingMessage: route } = await loadRouter();
let errSpy: ReturnType<typeof mock.method>;
const FROM = "whatsapp:+5511987654321";

beforeEach(() => {
  resetHarness();
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  errSpy = mock.method(console, "error", (...a: unknown[]) => void harness.logs.push(a));
});
afterEach(() => {
  mock.timers.reset();
  errSpy.mock.restore();
});
after(() => mock.reset());

test("PARAR: grava opt-out só com dígitos, sem duplicar, e o fluxo segue normal", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  const res = await route({ from: FROM, body: "PARAR" });
  const [up] = harness.db.callsFor("whatsapp_opt_outs", "upsert");
  assert.deepEqual(up.payload, { phone_e164: "5511987654321", source: "resposta_parar" });
  assert.deepEqual(up.options, { onConflict: "phone_e164", ignoreDuplicates: true });
  // PINADO: PARAR só registra o opt-out; a mensagem ainda é gravada e roteada (cai no FAQ/fallback).
  assert.equal(harness.db.callsFor("messages", "insert").length, 1);
  assert.equal(res.intent, "atendimento_geral");
});

test("PARAR: variações de pontuação/caixa contam; frase comum não", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: " Sair. " });
  assert.equal(harness.db.callsFor("whatsapp_opt_outs", "upsert").length, 1);
  // PINADO: "cancelar" também vale como opt-out de disparos em massa.
  await route({ from: FROM, body: "cancelar" });
  assert.equal(harness.db.callsFor("whatsapp_opt_outs", "upsert").length, 2);
  await route({ from: FROM, body: "quero parar de pagar" });
  assert.equal(harness.db.callsFor("whatsapp_opt_outs", "upsert").length, 2);
});

test("PARAR: falha ao gravar opt-out só loga e a mensagem continua processada", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.db.failOn("whatsapp_opt_outs", "upsert");
  const res = await route({ from: FROM, body: "parar" });
  assert.ok(harness.logs.some((l) => String(l[0]).includes("Falha ao registrar opt-out")));
  assert.equal(harness.db.callsFor("messages", "insert").length, 1);
  assert.equal(res.intent, "atendimento_geral");
});

test("número desconhecido: cria conversa lead, grava a mensagem de entrada e atualiza a conversa", async () => {
  arrange();
  await route({ from: FROM, body: "Olá, tudo bem?  quero info", messageSid: "SM1" });
  const [conv] = harness.db.callsFor("twilio_conversations", "insert");
  assert.deepEqual(conv.payload, {
    phone_number: "+5511987654321",
    patient_id: null,
    guardian_id: null,
    clinic_id: "c0000000-0000-0000-0000-000000000001",
    kind: "lead",
  });
  const [msg] = harness.db.callsFor("messages", "insert");
  assert.deepEqual(msg.payload, {
    patient_id: null,
    guardian_id: null,
    conversation_id: "conv-new",
    sender_type: "user",
    channel: "whatsapp",
    direction: "inbound",
    body: "Olá, tudo bem?  quero info",
    media_url: null,
    sent_at: NOW_ISO,
    twilio_sid: "SM1",
  });
  const [upd] = harness.db.callsFor("twilio_conversations", "update");
  assert.deepEqual(upd.payload, {
    last_message_at: NOW_ISO,
    last_inbound_at: NOW_ISO,
    last_message_preview: "Olá, tudo bem? quero info",
  });
  assert.deepEqual(upd.filters, [["eq", "id", "conv-new"]]);
  const rpc = harness.db.callsFor("rpc:increment_conversation_unread");
  assert.deepEqual(rpc[0].payload, { p_conversation_id: "conv-new" });
});

test("a mensagem é gravada ANTES de atualizar a conversa e de incrementar o unread", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: "oi", messageSid: "SM2" });
  const seq = harness.db.calls.map((c) => `${c.table}.${c.op}`);
  assert.ok(seq.indexOf("messages.insert") < seq.indexOf("twilio_conversations.update"));
  assert.ok(seq.indexOf("twilio_conversations.update") < seq.indexOf("rpc:increment_conversation_unread.rpc"));
});

test("sem MessageSid grava twilio_sid null; mídia vira media_url e preview [mídia]", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: "", mediaUrl0: "https://m/x.jpg", media: [{ url: "https://m/x.jpg", contentType: "image/jpeg" }] });
  const [msg] = harness.db.callsFor("messages", "insert");
  assert.equal((msg.payload as { twilio_sid: unknown }).twilio_sid, null);
  assert.equal((msg.payload as { media_url: unknown }).media_url, "https://m/x.jpg");
  const [upd] = harness.db.callsFor("twilio_conversations", "update");
  assert.equal((upd.payload as { last_message_preview: string }).last_message_preview, "[mídia]");
});

test("preview é truncado em 120 caracteres com reticências", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: "a".repeat(200) });
  const [upd] = harness.db.callsFor("twilio_conversations", "update");
  assert.equal((upd.payload as { last_message_preview: string }).last_message_preview, `${"a".repeat(120)}…`);
});

test("responsável cadastrado: mensagem e conversa levam patient_id/guardian_id; conversa nasce patient", async () => {
  arrange({ guardian: { id: "g1", patient_id: "p1", phone: "(11) 98765-4321" } });
  await route({ from: FROM, body: "oi" });
  const [conv] = harness.db.callsFor("twilio_conversations", "insert");
  assert.equal((conv.payload as { kind: string }).kind, "patient");
  const [msg] = harness.db.callsFor("messages", "insert");
  assert.equal((msg.payload as { patient_id: string }).patient_id, "p1");
  assert.equal((msg.payload as { guardian_id: string }).guardian_id, "g1");
});

test("responsável com DDD diferente e mesmo sufixo NÃO é associado", async () => {
  arrange({ guardian: { id: "g1", patient_id: "p1", phone: "21987654321" } });
  await route({ from: FROM, body: "oi" });
  const [msg] = harness.db.callsFor("messages", "insert");
  assert.equal((msg.payload as { patient_id: unknown }).patient_id, null);
});

test("conversa lead existente é promovida quando o telefone passa a casar com um responsável", async () => {
  arrange({ conversation: { id: "c1", kind: "lead", patient_id: null }, guardian: { id: "g1", patient_id: "p1", phone: "11987654321" } });
  await route({ from: FROM, body: "oi" });
  const [promo] = harness.db.callsFor("twilio_conversations", "update");
  assert.deepEqual(promo.payload, { patient_id: "p1", guardian_id: "g1", kind: "patient" });
  assert.equal(harness.db.callsFor("twilio_conversations", "insert").length, 0);
});

test("conversa encerrada volta para 'open' quando o contato escreve", async () => {
  arrange({ conversation: { id: "c1", status: "closed" } });
  await route({ from: FROM, body: "oi" });
  const upds = harness.db.callsFor("twilio_conversations", "update");
  const last = upds[upds.length - 1];
  assert.equal((last.payload as { status: string }).status, "open");
});

test("conversa aberta não reescreve status", async () => {
  arrange({ conversation: { id: "c1", status: "open" } });
  await route({ from: FROM, body: "oi" });
  const [upd] = harness.db.callsFor("twilio_conversations", "update");
  assert.equal("status" in (upd.payload as object), false);
});

test("reentrega (23505): devolve duplicate_delivery sem atualizar conversa, unread nem rodar bots", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.db.on("messages", "insert", { error: { code: "23505", message: "dup" } });
  const res = await route({ from: FROM, body: "oi", messageSid: "SM9" });
  assert.deepEqual(res, { replyMessage: "", intent: "duplicate_delivery" });
  assert.equal(harness.db.callsFor("twilio_conversations", "update").length, 0);
  assert.equal(harness.db.callsFor("rpc:increment_conversation_unread").length, 0);
  assert.deepEqual(invokedNames(), []);
});

test("outro erro ao gravar a mensagem: fail-closed (pipeline_error), nenhum bot roda", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.db.on("messages", "insert", { error: { code: "XX000", message: "db down" } });
  const res = await route({ from: FROM, body: "oi" });
  assert.deepEqual(res, { replyMessage: "", intent: "pipeline_error" });
  assert.deepEqual(invokedNames(), []);
  assert.ok(harness.logs.some((l) => String(l[0]).includes("Central Multicanal")));
});

test("falha ao criar a conversa: pipeline_error e a mensagem não é gravada", async () => {
  arrange();
  harness.db.on("twilio_conversations", "insert", { error: { message: "rls" } });
  const res = await route({ from: FROM, body: "oi" });
  assert.equal(res.intent, "pipeline_error");
  assert.equal(res.replyMessage, "");
  assert.equal(harness.db.callsFor("messages", "insert").length, 0);
});

test("falha na consulta de responsáveis: pipeline_error (o bot não fala por cima de um humano)", async () => {
  arrange();
  harness.db.failOn("guardians", "select");
  const res = await route({ from: FROM, body: "oi" });
  assert.equal(res.intent, "pipeline_error");
  assert.deepEqual(invokedNames(), []);
});

test("falha no increment do unread (rpc) vira pipeline_error, mas a mensagem já ficou gravada", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.db.failOn("rpc:increment_conversation_unread", "rpc");
  const res = await route({ from: FROM, body: "oi" });
  assert.equal(res.intent, "pipeline_error");
  assert.equal(harness.db.callsFor("messages", "insert").length, 1);
});

test("telefone é normalizado para E.164 (sem prefixo whatsapp:, com +55)", async () => {
  arrange();
  await route({ from: "whatsapp:11987654321", body: "oi" });
  const [conv] = harness.db.callsFor("twilio_conversations", "insert");
  assert.equal((conv.payload as { phone_number: string }).phone_number, "+5511987654321");
  const sel = harness.db.callsFor("twilio_conversations", "select")[0];
  assert.deepEqual(sel.filters[0], ["eq", "phone_number", "+5511987654321"]);
});

test("last_inbound_at e last_message_at passam a ser o instante da mensagem atual, mesmo havendo valor anterior", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: new Date(NOW_MS - 3600_000).toISOString() }, recentOutbound: true });
  await route({ from: FROM, body: "oi" });
  const [upd] = harness.db.callsFor("twilio_conversations", "update");
  assert.equal((upd.payload as { last_inbound_at: string }).last_inbound_at, NOW_ISO);
  assert.equal((upd.payload as { last_message_at: string }).last_message_at, NOW_ISO);
});
