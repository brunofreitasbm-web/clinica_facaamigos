// Caracterização de lib/handoff-resume.ts (captura, cron de convite/SLA e resposta SIM/MENU).
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, twilioModuleMock } from "./helpers/bots-anamnese-fake-supabase.ts";
import {
  OUT_OF_RESUME_REPLY,
  PENDING_WAIT_REPLY,
  RESUME_OFFER_TEXT,
  RESUME_YES_INTRO,
  type ResumeSnapshot,
} from "../lib/handoff-resume-pure.ts";
import { EVAL_BUTTON_YES } from "../lib/evaluation-offer-reply-pure.ts";

const NOW = Date.parse("2026-11-09T14:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const PHONE = "+5511999990000";

const fake = createFakeSupabase();
let sent: { to: string; message: string }[] = [];
let sendResult: { success: boolean; messageId?: string } = { success: true, messageId: "SM1" };
let windowOpen = true;
let windowThrowsFor: string | null = null;
let businessHours = true;
let notified: string[] = [];
let menuCalls: unknown[] = [];
let offerCalls: any[] = [];
let offerResult: { handled: boolean; replyMessage: string } = { handled: true, replyMessage: "LISTA DE HORARIOS" };

async function load() {
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fake.client } });
  mock.module("@/lib/twilio", { namedExports: twilioModuleMock() });
  mock.module("@/lib/whatsapp", {
    namedExports: {
      sendWhatsApp: async (o: { to: string; message: string }) => {
        sent.push(o);
        return sendResult;
      },
    },
  });
  mock.module("@/lib/whatsapp-window", {
    namedExports: {
      isWhatsAppWindowOpen: async (phone: string) => {
        if (windowThrowsFor && phone === windowThrowsFor) throw new Error("boom");
        return windowOpen;
      },
    },
  });
  mock.module("@/lib/twilio-faq-bot", { namedExports: { isWithinBusinessHoursNow: async () => businessHours } });
  mock.module("@/lib/web-push", { namedExports: { notifyStaffOfConversation: async (id: string) => void notified.push(id) } });
  mock.module("@/lib/welcome-menu", {
    namedExports: {
      sendMainMenu: async (p: unknown) => {
        menuCalls.push(p);
        return { replyMessage: "MENU PRINCIPAL" };
      },
    },
  });
  mock.module("@/lib/evaluation-offer", {
    namedExports: {
      processEvaluationOfferStep: async (p: unknown) => {
        offerCalls.push(p);
        return offerResult;
      },
    },
  });
  return import("@/lib/handoff-resume");
}

beforeEach(() => {
  fake.reset();
  sent = [];
  sendResult = { success: true, messageId: "SM1" };
  windowOpen = true;
  windowThrowsFor = null;
  businessHours = true;
  notified = [];
  menuCalls = [];
  offerCalls = [];
  offerResult = { handled: true, replyMessage: "LISTA DE HORARIOS" };
});
afterEach(() => mock.reset());

const snap = (over: Partial<ResumeSnapshot> = {}): ResumeSnapshot => ({
  step: "awaiting_child_birth_date",
  flow: null,
  lead_id: null,
  collected_data: { child_name: "Ana Souza" },
  captured_at: ago(20),
  offered_at: null,
  ...over,
});

const conv = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  phone_number: PHONE,
  patient_id: "p1",
  guardian_id: "g1",
  escalated_at: ago(20),
  handoff_resume: snap(),
  assigned_to: null,
  pending_sla_notified_at: null,
  ...over,
});

function silenceErrors<T>(fn: () => Promise<T>) {
  const orig = console.error;
  const errs: unknown[][] = [];
  console.error = (...a: unknown[]) => void errs.push(a);
  return fn().finally(() => (console.error = orig)).then((v) => ({ v, errs }));
}

// ---------------------------------------------------------------- captureResumeSnapshot

test("captureResumeSnapshot: lê a sessão do telefone normalizado e devolve a foto da etapa", async () => {
  await load();
  const { captureResumeSnapshot } = await import("@/lib/handoff-resume-capture");
  fake.when("chatbot_sessions", "select", { data: { current_step: "awaiting_plan", flow: null, lead_id: "l1", collected_data: { child_name: "Ana" } }, error: null });
  const s = await captureResumeSnapshot("whatsapp:11999990000");
  assert.equal(s?.step, "awaiting_plan");
  assert.equal(s?.lead_id, "l1");
  assert.deepEqual(s?.collected_data, { child_name: "Ana" });
  assert.equal(s?.offered_at, null);
  assert.ok(s?.captured_at);
  const sel = fake.of("chatbot_sessions", "select")[0];
  assert.equal(fake.filterVal(sel, "phone_number"), PHONE);
});

test("captureResumeSnapshot: etapa que não vale retomar ou sem sessão devolve null", async () => {
  await load();
  const { captureResumeSnapshot } = await import("@/lib/handoff-resume-capture");
  fake.when("chatbot_sessions", "select", { data: { current_step: "pending_supervisor", flow: null }, error: null }, { once: true });
  assert.equal(await captureResumeSnapshot(PHONE), null);
  assert.equal(await captureResumeSnapshot(PHONE), null);
});

test("captureResumeSnapshot: erro do banco é engolido (null) e logado", async () => {
  await load();
  const { captureResumeSnapshot } = await import("@/lib/handoff-resume-capture");
  fake.when("chatbot_sessions", "select", () => {
    throw new Error("db fora");
  });
  const { v, errs } = await silenceErrors(() => captureResumeSnapshot(PHONE));
  assert.equal(v, null);
  assert.equal(errs.length, 1);
});

// ---------------------------------------------------------------- runHandoffResumeTick

test("tick: sem linha de configuração usa os padrões (15 min de retomada, 30 de SLA)", async () => {
  const { runHandoffResumeTick } = await load();
  // conversa escalada há 20 min: passou dos 15 (convite) e não dos 30 (SLA)
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 1, slaAlerts: 0, skipped: 0 });
});

test("tick: lê as configurações da clínica de desenvolvimento", async () => {
  const { runHandoffResumeTick } = await load();
  await runHandoffResumeTick(NOW);
  const sel = fake.of("chatbot_settings", "select")[0];
  assert.equal(sel.selected, "handoff_resume_minutes, pending_sla_minutes");
  assert.ok(fake.filterVal(sel, "clinic_id"));
});

test("tick: retomada e SLA em 0 desligam tudo sem nem consultar as conversas", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("chatbot_settings", "select", { data: { handoff_resume_minutes: 0, pending_sla_minutes: 0 }, error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 0, skipped: 0 });
  assert.equal(fake.of("twilio_conversations").length, 0);
});

test("tick: fora do horário comercial nada acontece (não consulta conversas)", async () => {
  const { runHandoffResumeTick } = await load();
  businessHours = false;
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 0, skipped: 0 });
  assert.equal(fake.of("twilio_conversations").length, 0);
  assert.equal(sent.length, 0);
});

test("tick: só uma das duas funções ligada ainda roda (retomada 0, SLA padrão)", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("chatbot_settings", "select", { data: { handoff_resume_minutes: 0 }, error: null });
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(40) })], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 0);
  assert.equal(r.slaAlerts, 1);
});

test("tick: busca só conversas pendentes, com bot desligado e escaladas, mais antigas primeiro, até 100", async () => {
  const { runHandoffResumeTick } = await load();
  await runHandoffResumeTick(NOW);
  const q = fake.of("twilio_conversations", "select")[0];
  assert.equal(fake.filterVal(q, "status"), "pending");
  assert.equal(fake.filterVal(q, "is_bot_active"), false);
  const notFilter = q.filters.find((f) => f.op === "not");
  assert.equal(notFilter?.col, "escalated_at");
  assert.deepEqual(notFilter?.val, ["is", null]);
  assert.deepEqual(q.modifiers.find((m) => m.name === "order")?.args, ["escalated_at", { ascending: true }]);
  assert.deepEqual(q.modifiers.find((m) => m.name === "limit")?.args, [100]);
});

test("tick: convite marca offered_at ANTES de enviar, só com bot desligado, e registra a mensagem do bot", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 1);
  assert.deepEqual(sent, [{ to: PHONE, message: RESUME_OFFER_TEXT }]);

  const claim = fake.of("twilio_conversations", "update")[0];
  assert.equal(claim.payload.handoff_resume.offered_at, new Date(NOW).toISOString());
  assert.equal(claim.payload.handoff_resume.step, "awaiting_child_birth_date");
  assert.equal(fake.filterVal(claim, "id"), "c1");
  assert.equal(fake.filterVal(claim, "is_bot_active"), false);

  const msg = fake.of("messages", "insert")[0];
  assert.equal(msg.payload.sender_type, "bot");
  assert.equal(msg.payload.direction, "outbound");
  assert.equal(msg.payload.intent, "retomada_fluxo_convite");
  assert.equal(msg.payload.body, RESUME_OFFER_TEXT);
  assert.equal(msg.payload.conversation_id, "c1");
  assert.equal(msg.payload.twilio_sid, "SM1");
  assert.equal(msg.payload.delivery_status, "sent");
  const preview = fake.of("twilio_conversations", "update")[1];
  assert.ok(preview.payload.last_message_preview.startsWith("Oi! 💙 A nossa equipe"));

  // ordem: marca (update) -> envia -> grava mensagem
  const iClaim = fake.calls.indexOf(claim);
  const iMsg = fake.calls.indexOf(msg);
  assert.ok(iClaim < iMsg);
});

test("tick: se o bot já foi religado (claim sem linhas) não envia nada", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 0);
  assert.equal(sent.length, 0);
  assert.equal(fake.of("messages", "insert").length, 0);
});

test("tick: envio falha — convite fica marcado (não insiste), mensagem registrada como failed e offered não conta", async () => {
  const { runHandoffResumeTick } = await load();
  sendResult = { success: false };
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 0);
  assert.equal(fake.of("twilio_conversations", "update")[0].payload.handoff_resume.offered_at, new Date(NOW).toISOString());
  const msg = fake.of("messages", "insert")[0];
  assert.equal(msg.payload.delivery_status, "failed");
  assert.equal(msg.payload.twilio_sid, null);
});

test("tick: falha ao gravar a mensagem é engolida e logada; o envio já contou", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  fake.when("messages", "insert", () => {
    throw new Error("insert falhou");
  });
  const { v, errs } = await silenceErrors(() => runHandoffResumeTick(NOW));
  assert.equal(v.offered, 1);
  assert.equal(errs.length, 1);
});

test("tick: conversa cedo demais (escalada há 5 min) não recebe convite e conta como pulada", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(5) })], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 0, skipped: 1 });
  assert.equal(fake.of("twilio_conversations", "update").length, 0);
});

test("tick: atendente atribuído bloqueia convite e SLA", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ assigned_to: "u1", escalated_at: ago(60) })], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 0, skipped: 1 });
  assert.equal(notified.length, 0);
});

test("tick: humano respondeu depois do escalonamento bloqueia convite e SLA", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(60) })], error: null });
  fake.when("messages", "select", { data: [{ sent_at: ago(10) }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 0, skipped: 1 });
  const q = fake.of("messages", "select")[0];
  assert.equal(fake.filterVal(q, "conversation_id"), "c1");
  assert.equal(fake.filterVal(q, "direction"), "outbound");
  assert.equal(fake.filterVal(q, "sender_type"), "agent");
});

test("tick: humano que respondeu ANTES do escalonamento não bloqueia", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  fake.when("messages", "select", { data: [{ sent_at: ago(90) }], error: null });
  assert.equal((await runHandoffResumeTick(NOW)).offered, 1);
});

test("tick: janela de 24h fechada impede o convite", async () => {
  const { runHandoffResumeTick } = await load();
  windowOpen = false;
  fake.when("twilio_conversations", "select", { data: [conv()], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 0);
  assert.equal(sent.length, 0);
});

test("tick: convite já feito (offered_at) não se repete", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ handoff_resume: snap({ offered_at: ago(3) }) })], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.offered, 0);
  assert.equal(sent.length, 0);
  assert.equal(fake.of("twilio_conversations", "update").length, 0);
});

test("tick: SLA vencido sem convite: marca pending_sla_notified_at, avisa a equipe e manda o aviso de espera ao lead", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(40), handoff_resume: null })], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 1, skipped: 0 });
  const mark = fake.of("twilio_conversations", "update")[0];
  assert.equal(mark.payload.pending_sla_notified_at, new Date(NOW).toISOString());
  assert.deepEqual(notified, ["c1"]);
  assert.deepEqual(sent, [{ to: PHONE, message: PENDING_WAIT_REPLY }]);
  assert.equal(fake.of("messages", "insert")[0].payload.intent, "pendente_sla_espera");
});

test("tick: SLA vencido com janela fechada alerta a equipe mas não escreve ao lead", async () => {
  const { runHandoffResumeTick } = await load();
  windowOpen = false;
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(40), handoff_resume: null })], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.slaAlerts, 1);
  assert.deepEqual(notified, ["c1"]);
  assert.equal(sent.length, 0);
});

test("tick: convite e SLA na mesma passada — lead recebe só o convite, equipe é avisada", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", { data: [conv({ escalated_at: ago(40) })], error: null });
  fake.when("twilio_conversations", "update", { data: [{ id: "c1" }], error: null });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 1, slaAlerts: 1, skipped: 0 });
  assert.deepEqual(sent.map((s) => s.message), [RESUME_OFFER_TEXT]);
  assert.deepEqual(notified, ["c1"]);
});

test("tick: SLA já notificado não repete", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", {
    data: [conv({ escalated_at: ago(40), handoff_resume: null, pending_sla_notified_at: ago(5) })],
    error: null,
  });
  const r = await runHandoffResumeTick(NOW);
  assert.equal(r.slaAlerts, 0);
  assert.equal(notified.length, 0);
});

test("PINADO: 'skipped' usa o total acumulado de alertas; depois do 1º alerta, conversas puladas seguintes não contam", async () => {
  const { runHandoffResumeTick } = await load();
  fake.when("twilio_conversations", "select", {
    data: [
      conv({ id: "a", escalated_at: ago(40), handoff_resume: null }),
      conv({ id: "b", escalated_at: ago(5), handoff_resume: null }),
    ],
    error: null,
  });
  const r = await runHandoffResumeTick(NOW);
  assert.deepEqual(r, { offered: 0, slaAlerts: 1, skipped: 0 });
});

test("tick: erro numa conversa não derruba as outras; erro é logado", async () => {
  const { runHandoffResumeTick } = await load();
  windowThrowsFor = "+5511111110000";
  fake.when("twilio_conversations", "select", {
    data: [conv({ id: "ruim", phone_number: "+5511111110000" }), conv({ id: "boa" })],
    error: null,
  });
  fake.when("twilio_conversations", "update", { data: [{ id: "boa" }], error: null });
  const { v, errs } = await silenceErrors(() => runHandoffResumeTick(NOW));
  assert.equal(v.offered, 1);
  assert.equal(errs.length, 1);
  assert.equal(fake.of("messages", "insert")[0].payload.conversation_id, "boa");
});

// ---------------------------------------------------------------- handleResumeReply

const offeredConv = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  phone_number: PHONE,
  patient_id: "p1",
  guardian_id: "g1",
  escalated_at: ago(30),
  handoff_resume: snap({ offered_at: ago(10) }),
  ...over,
});
const reply = (body: string) => ({ conversationId: "c1", phone: "whatsapp:+5511999990000", body });

test("resposta: conversa inexistente ou sem convite feito => null sem gravar", async () => {
  const { handleResumeReply } = await load();
  assert.equal(await handleResumeReply(reply("sim")), null);
  fake.when("twilio_conversations", "select", { data: offeredConv({ handoff_resume: snap() }), error: null });
  assert.equal(await handleResumeReply(reply("sim")), null);
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("resposta: texto que não é SIM/MENU segue o roteador normal (null) sem gravar", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv(), error: null });
  assert.equal(await handleResumeReply(reply("qual o endereço de vocês?")), null);
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("resposta: humano falou depois do escalonamento => limpa a foto e devolve null", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv(), error: null });
  fake.when("messages", "select", { data: [{ sent_at: ago(5) }], error: null });
  assert.equal(await handleResumeReply(reply("sim")), null);
  const upd = fake.of("twilio_conversations", "update")[0];
  assert.deepEqual(upd.payload, { handoff_resume: null });
  assert.equal(fake.filterVal(upd, "id"), "c1");
  assert.equal(fake.of("chatbot_sessions").length, 0);
});

test("resposta MENU: religa o bot, limpa a foto e devolve o menu principal", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv(), error: null });
  const r = await handleResumeReply(reply("menu"));
  assert.deepEqual(r, { handled: true, replyMessage: "MENU PRINCIPAL", intent: "menu_inicial" });
  assert.deepEqual(fake.of("twilio_conversations", "update")[0].payload, { handoff_resume: null, is_bot_active: true });
  assert.deepEqual(menuCalls, [{ phone: PHONE, conversationId: "c1" }]);
  assert.equal(fake.of("chatbot_sessions").length, 0);
});

test("resposta NÃO equivale a MENU", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv(), error: null });
  const r = await handleResumeReply(reply("não"));
  assert.equal(r?.intent, "menu_inicial");
});

test("resposta SIM em etapa do AGENDAR: restaura a sessão e repete a pergunta da etapa", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv(), error: null });
  const r = await handleResumeReply(reply("SIM"));
  assert.equal(r?.intent, "retomada_fluxo");
  assert.equal(r?.replyMessage, `${RESUME_YES_INTRO}\n\nQual a *data de nascimento* de Ana Souza? (ex.: 15/03/2018)`);

  const clear = fake.of("twilio_conversations", "update")[0];
  assert.deepEqual(clear.payload, { handoff_resume: null, is_bot_active: true });
  const up = fake.of("chatbot_sessions", "upsert")[0];
  assert.equal(up.payload.phone_number, PHONE);
  assert.equal(up.payload.current_step, "awaiting_child_birth_date");
  assert.equal(up.payload.flow, null);
  assert.equal(up.payload.lead_id, null);
  assert.deepEqual(up.payload.collected_data, { child_name: "Ana Souza" });
  assert.deepEqual(up.options, { onConflict: "phone_number" });
  assert.ok(fake.calls.indexOf(clear) < fake.calls.indexOf(up));
  assert.equal(sent.length, 0);
  assert.equal(offerCalls.length, 0);
});

test("resposta SIM com etapa sem pergunta conhecida: religa, restaura e devolve o aviso 'indisponível'", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv({ handoff_resume: snap({ step: "pending_supervisor", offered_at: ago(1) }) }), error: null });
  const r = await handleResumeReply(reply("sim"));
  assert.deepEqual(r, { handled: true, replyMessage: OUT_OF_RESUME_REPLY, intent: "retomada_fluxo_indisponivel" });
  assert.equal(fake.of("chatbot_sessions", "upsert").length, 1);
});

test("resposta SIM com collected_data nulo grava {} na sessão", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", {
    data: offeredConv({ handoff_resume: { ...snap({ offered_at: ago(1) }), collected_data: null } }),
    error: null,
  });
  await handleResumeReply(reply("sim"));
  assert.deepEqual(fake.of("chatbot_sessions", "upsert")[0].payload.collected_data, {});
});

test("resposta SIM na oferta de horários: restaura flow/lead, manda a introdução e reabre a lista pelo botão SIM", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", {
    data: offeredConv({ handoff_resume: snap({ step: "eval_offer_awaiting_choice", flow: "eval_offer", lead_id: "l9", offered_at: ago(1) }) }),
    error: null,
  });
  const r = await handleResumeReply(reply("sim"));
  assert.deepEqual(r, { handled: true, replyMessage: "LISTA DE HORARIOS", intent: "retomada_fluxo" });
  const up = fake.of("chatbot_sessions", "upsert")[0];
  assert.equal(up.payload.flow, "eval_offer");
  assert.equal(up.payload.lead_id, "l9");
  assert.deepEqual(sent, [{ to: PHONE, message: RESUME_YES_INTRO }]);
  assert.equal(fake.of("messages", "insert")[0].payload.intent, "retomada_fluxo");
  assert.deepEqual(offerCalls, [{ from: PHONE, body: "", buttonPayload: EVAL_BUTTON_YES }]);
});

test("resposta SIM na oferta de horários quando a oferta não responde: aviso 'indisponível'", async () => {
  const { handleResumeReply } = await load();
  offerResult = { handled: false, replyMessage: "" };
  fake.when("twilio_conversations", "select", {
    data: offeredConv({ handoff_resume: snap({ step: "eval_offer_awaiting_interest", flow: "eval_offer", offered_at: ago(1) }) }),
    error: null,
  });
  const r = await handleResumeReply(reply("sim"));
  assert.deepEqual(r, { handled: true, replyMessage: OUT_OF_RESUME_REPLY, intent: "retomada_fluxo_indisponivel" });
  assert.equal(sent.length, 1);
});

test("resposta: escalated_at ausente com mensagem de humano antiga não bloqueia o SIM", async () => {
  const { handleResumeReply } = await load();
  fake.when("twilio_conversations", "select", { data: offeredConv({ escalated_at: null }), error: null });
  fake.when("messages", "select", { data: [{ sent_at: ago(5) }], error: null });
  const r = await handleResumeReply(reply("sim"));
  assert.equal(r?.intent, "retomada_fluxo");
});
