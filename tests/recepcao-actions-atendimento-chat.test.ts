// Caracterização das actions de conversa de app/recepcao/atendimento/actions.ts
// (mensagem manual, modelo, menu, bot, assumir, encerrar, notas e respostas rápidas).
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, filterOf } from "./helpers/recepcao-actions-fake.ts";
import { am, resetAtendimentoMocks, installAtendimentoMocks } from "./helpers/recepcao-actions-atendimento-mocks.ts";

const NOW_ISO = "2026-11-28T15:00:00.000Z";
let A: typeof import("@/app/recepcao/atendimento/actions");
let consoleError: ReturnType<typeof mock.method>;

before(async () => {
  installAtendimentoMocks();
  A = await import("@/app/recepcao/atendimento/actions");
});
beforeEach(() => {
  resetEnv();
  resetAtendimentoMocks();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW_ISO) });
  consoleError = mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.timers.reset();
  consoleError.mock.restore();
});
after(() => mock.reset());

const conv = (over: Record<string, unknown> = {}) => ({ id: "c1", phone_number: "+5511999990000", patient_id: "p1", guardian_id: "g1", ...over });
const withConv = (over: Record<string, unknown> = {}) => env.server.on("twilio_conversations", "select", { data: conv(over) });
const msgInserts = () => env.server.calls("messages", "insert");
const convUpdates = () => env.server.calls("twilio_conversations", "update");

// ───────────────────────── sendManualMessage ─────────────────────────

test("sendManualMessage: mensagem vazia nem toca no banco nem no WhatsApp", async () => {
  assert.deepEqual(await A.sendManualMessage("c1", "   "), { success: false, error: "Mensagem vazia." });
  assert.equal(env.server.log.length, 0);
  assert.equal(am.sendCalls.length, 0);
});

test("sendManualMessage: conversa inexistente ou erro de leitura", async () => {
  assert.deepEqual(await A.sendManualMessage("c1", "oi"), { success: false, error: "Conversa não encontrada." });
  env.server.on("twilio_conversations", "select", { data: conv(), error: { message: "x" } });
  assert.deepEqual(await A.sendManualMessage("c1", "oi"), { success: false, error: "Conversa não encontrada." });
  assert.equal(am.sendCalls.length, 0);
});

test("sendManualMessage: feliz envia, grava a mensagem do atendente e tira o bot da frente", async () => {
  withConv();
  const r = await A.sendManualMessage("c1", "  Olá, tudo bem?  ");
  assert.deepEqual(r, { success: true });
  assert.deepEqual(am.sendCalls, [{ to: "+5511999990000", message: "Olá, tudo bem?" }]);
  assert.deepEqual(msgInserts()[0].payload, {
    patient_id: "p1",
    guardian_id: "g1",
    conversation_id: "c1",
    sender_type: "agent",
    channel: "whatsapp",
    direction: "outbound",
    body: "Olá, tudo bem?",
    sent_at: NOW_ISO,
    twilio_sid: "SM1",
    delivery_status: "sent",
    sent_by: "user-1",
  });
  assert.deepEqual(convUpdates()[0].payload, {
    last_message_at: NOW_ISO,
    last_message_preview: "Olá, tudo bem?",
    status: "open",
    escalation_reason: null,
    is_bot_active: false,
  });
  assert.deepEqual(filterOf(convUpdates()[0], "eq"), ["id", "c1"]);
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento"]);
  // o envio acontece antes de gravar
  assert.equal(env.server.log.findIndex((c) => c.table === "messages"), 1);
});

test("sendManualMessage: sem usuário logado grava sent_by null; prévia da conversa é truncada em 120 + reticências", async () => {
  resetEnv({ user: null });
  withConv();
  await A.sendManualMessage("c1", "x".repeat(130));
  assert.equal((msgInserts()[0].payload as { sent_by: unknown }).sent_by, null);
  assert.equal((convUpdates()[0].payload as { last_message_preview: string }).last_message_preview, `${"x".repeat(120)}…`);
});

test("sendManualMessage: sem twilio_sid grava null", async () => {
  withConv();
  am.sendResult = { success: true };
  await A.sendManualMessage("c1", "oi");
  assert.equal((msgInserts()[0].payload as { twilio_sid: unknown }).twilio_sid, null);
});

test("sendManualMessage: conta/KYC pendente na Twilio grava como simulada, sem prévia, e avisa", async () => {
  for (const error of ["Erro 20003 auth", "falta compliance profile", "Trust Hub pendente", "provedor não está configurado"]) {
    resetEnv();
    withConv();
    am.sendResult = { success: false, error };
    const r = await A.sendManualMessage("c1", "oi");
    assert.equal(r.success, true, error);
    assert.ok("warning" in r && r.warning?.startsWith("Mensagem registrada no histórico local"));
    assert.equal((msgInserts()[0].payload as { delivery_status: string }).delivery_status, "simulated_dev");
    // PINADO: nesse caminho a prévia da conversa NÃO é atualizada (só last_message_at/status/escalação/bot).
    assert.deepEqual(convUpdates()[0].payload, { last_message_at: NOW_ISO, status: "open", escalation_reason: null, is_bot_active: false });
    assert.deepEqual(env.revalidated, ["/recepcao/atendimento"]);
  }
});

test("sendManualMessage: fora da janela de 24h grava 'failed', devolve windowClosed e NÃO mexe na conversa", async () => {
  withConv();
  am.sendResult = { success: false, error: "63016", errorCode: 63016 };
  const r = await A.sendManualMessage("c1", "oi");
  assert.deepEqual(r, {
    success: false,
    error: "Essa conversa está fora da janela de 24h do WhatsApp — envie um modelo aprovado para reabri-la.",
    windowClosed: true,
  });
  assert.equal((msgInserts()[0].payload as { delivery_status: string }).delivery_status, "failed");
  assert.equal(convUpdates().length, 0);
  assert.deepEqual(env.revalidated, []);
});

test("sendManualMessage: outra falha de envio devolve o erro (ou o padrão) e fica registrada como 'failed'", async () => {
  withConv();
  am.sendResult = { success: false, error: "timeout" };
  assert.deepEqual(await A.sendManualMessage("c1", "oi"), { success: false, error: "timeout" });
  am.sendResult = { success: false };
  assert.deepEqual(await A.sendManualMessage("c1", "oi"), { success: false, error: "Falha ao enviar mensagem pelo Twilio WhatsApp." });
  assert.equal(convUpdates().length, 0);
});

test("sendManualMessage: erro ao gravar a mensagem devolve o erro do banco e não atualiza a conversa (PINADO: o WhatsApp já foi enviado)", async () => {
  withConv();
  env.server.on("messages", "insert", { error: { message: "rls" } });
  assert.deepEqual(await A.sendManualMessage("c1", "oi"), { success: false, error: "rls" });
  assert.equal(am.sendCalls.length, 1);
  assert.equal(convUpdates().length, 0);
});

test("sendManualMessage: coluna sent_by ausente no banco refaz o insert sem ela", async () => {
  withConv();
  env.server.queue("messages", "insert", { error: { message: "column messages.sent_by does not exist", code: "42703" } }, {});
  const warn = mock.method(console, "warn", () => {});
  const r = await A.sendManualMessage("c1", "oi");
  warn.mock.restore();
  assert.deepEqual(r, { success: true });
  assert.equal(msgInserts().length, 2);
  assert.ok("sent_by" in (msgInserts()[0].payload as object));
  assert.ok(!("sent_by" in (msgInserts()[1].payload as object)));
});

// ───────────────────────── sendTemplateMessage ─────────────────────────

test("sendTemplateMessage: categoria sem modelo aprovado não consulta nada", async () => {
  assert.deepEqual(await A.sendTemplateMessage("c1", "inexistente", "texto"), { success: false, error: "Nenhum modelo aprovado configurado para esta categoria." });
  assert.equal(env.server.log.length, 0);
});

test("sendTemplateMessage: conversa inexistente", async () => {
  am.templates.reabrir = "HX1";
  assert.deepEqual(await A.sendTemplateMessage("c1", "reabrir", "texto"), { success: false, error: "Conversa não encontrada." });
  assert.equal(am.sendCalls.length, 0);
});

test("sendTemplateMessage: feliz envia com ContentSid e variáveis; histórico guarda a prévia e a categoria", async () => {
  am.templates.reabrir = "HX1";
  withConv();
  const r = await A.sendTemplateMessage("c1", "reabrir", "Olá Ana", { "1": "Ana" });
  assert.deepEqual(r, { success: true });
  assert.deepEqual(am.sendCalls, [{ to: "+5511999990000", message: "Olá Ana", contentSid: "HX1", contentVariables: { "1": "Ana" } }]);
  const p = msgInserts()[0].payload as Record<string, unknown>;
  assert.equal(p.template_key, "reabrir");
  assert.equal(p.delivery_status, "sent");
  assert.equal(p.body, "Olá Ana");
  assert.deepEqual(convUpdates()[0].payload, { last_message_at: NOW_ISO, last_message_preview: "Olá Ana", status: "open", escalation_reason: null, is_bot_active: false });
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento"]);
});

test("sendTemplateMessage: variáveis padrão são vazias", async () => {
  am.templates.reabrir = "HX1";
  withConv();
  await A.sendTemplateMessage("c1", "reabrir", "Oi");
  assert.deepEqual((am.sendCalls[0] as { contentVariables: unknown }).contentVariables, {});
});

test("sendTemplateMessage: falha de envio registra 'failed' e devolve erro; erro de gravação tem prioridade", async () => {
  am.templates.reabrir = "HX1";
  withConv();
  am.sendResult = { success: false };
  assert.deepEqual(await A.sendTemplateMessage("c1", "reabrir", "Oi"), { success: false, error: "Falha ao enviar o modelo pelo Twilio." });
  assert.equal((msgInserts()[0].payload as { delivery_status: string }).delivery_status, "failed");
  assert.equal(convUpdates().length, 0);
  am.sendResult = { success: false, error: "template rejeitado" };
  assert.deepEqual(await A.sendTemplateMessage("c1", "reabrir", "Oi"), { success: false, error: "template rejeitado" });
  env.server.on("messages", "insert", { error: { message: "rls" } });
  assert.deepEqual(await A.sendTemplateMessage("c1", "reabrir", "Oi"), { success: false, error: "rls" });
});

// ───────────────────────── sendMenuToLead ─────────────────────────

const HOURS = 3_600_000;
const inboundAgo = (h: number) => new Date(Date.parse(NOW_ISO) - h * HOURS).toISOString();

test("sendMenuToLead: sem login, conversa inexistente e janela de 24h fechada (inclusive sem mensagem recebida)", async () => {
  resetEnv({ user: null });
  assert.deepEqual(await A.sendMenuToLead("c1"), { success: false, error: "Sessão expirada." });
  resetEnv();
  assert.deepEqual(await A.sendMenuToLead("c1"), { success: false, error: "Conversa não encontrada." });
  const closedMsg = "Essa conversa está fora da janela de 24h do WhatsApp — envie um modelo aprovado para reabri-la.";
  withConv({ last_inbound_at: inboundAgo(25) });
  assert.deepEqual(await A.sendMenuToLead("c1"), { success: false, error: closedMsg });
  withConv({ last_inbound_at: null });
  assert.deepEqual(await A.sendMenuToLead("c1"), { success: false, error: closedMsg });
  assert.equal(am.menuCalls.length, 0);
});

test("sendMenuToLead: falha do envio do menu (janela fechada pelo provedor ou erro comum) e não religa o bot", async () => {
  withConv({ last_inbound_at: inboundAgo(1) });
  am.menuResult = { success: false, error: "x", errorCode: 63016 };
  assert.equal((await A.sendMenuToLead("c1")).success, false);
  assert.equal((await A.sendMenuToLead("c1") as { error: string }).error.startsWith("Essa conversa está fora da janela"), true);
  am.menuResult = { success: false, error: "provedor fora" };
  assert.deepEqual(await A.sendMenuToLead("c1"), { success: false, error: "provedor fora" });
  assert.equal(convUpdates().length, 0);
});

test("sendMenuToLead: feliz envia como o bot, descarta sessão de fluxo esquecida e religa o bot e libera o responsável", async () => {
  withConv({ last_inbound_at: inboundAgo(1) });
  env.admin.on("chatbot_sessions", "select", { data: { current_step: "agendar_nome", flow: "AGENDAR" } });
  const r = await A.sendMenuToLead("c1");
  assert.deepEqual(r, { success: true });
  assert.deepEqual(am.menuCalls, [{ phone: "+5511999990000", conversationId: "c1", sentBy: "user-1" }]);
  const su = env.admin.calls("chatbot_sessions", "update")[0];
  assert.deepEqual(su.payload, { current_step: "idle", flow: null, lead_id: null, collected_data: {}, updated_at: NOW_ISO });
  assert.deepEqual(filterOf(su, "eq"), ["phone_number", "+5511999990000"]);
  assert.deepEqual(convUpdates()[0].payload, { is_bot_active: true, status: "open", escalation_reason: null, assigned_to: null });
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento"]);
});

test("sendMenuToLead: sessão da oferta de avaliação, da supervisão ou ociosa é preservada", async () => {
  for (const session of [
    { current_step: "aguardando", flow: "eval_offer" },
    { current_step: "intake_pending_supervisor", flow: "INTAKE" },
    { current_step: "idle", flow: null },
    { current_step: "completed", flow: "AGENDAR" },
    null,
  ]) {
    resetEnv();
    withConv({ last_inbound_at: inboundAgo(1) });
    env.admin.on("chatbot_sessions", "select", { data: session });
    assert.equal((await A.sendMenuToLead("c1")).success, true);
    assert.equal(env.admin.calls("chatbot_sessions", "update").length, 0, JSON.stringify(session));
    assert.equal(convUpdates().length, 1);
  }
});

// ───────────────────────── bot / assumir / encerrar ─────────────────────────

test("toggleBotActive: ligar reabre e limpa escalação; desligar só desliga; erro devolve a mensagem sem revalidar", async () => {
  assert.deepEqual(await A.toggleBotActive("c1", true), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { is_bot_active: true, status: "open", escalation_reason: null });
  await A.toggleBotActive("c1", false);
  assert.deepEqual(convUpdates()[1].payload, { is_bot_active: false });
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento", "/recepcao/atendimento"]);
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.toggleBotActive("c1", true), { success: false, error: "rls" });
  assert.equal(env.revalidated.length, 2);
});

test("assignConversation: assumir grava o usuário e desliga o bot; soltar só limpa o responsável", async () => {
  resetEnv({ user: null });
  assert.deepEqual(await A.assignConversation("c1", true), { success: false, error: "Sessão expirada." });
  resetEnv();
  assert.deepEqual(await A.assignConversation("c1", true), { success: true, assignedTo: "user-1" });
  assert.deepEqual(convUpdates()[0].payload, { assigned_to: "user-1", is_bot_active: false });
  assert.deepEqual(await A.assignConversation("c1", false), { success: true, assignedTo: null });
  assert.deepEqual(convUpdates()[1].payload, { assigned_to: null });
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.assignConversation("c1", true), { success: false, error: "rls" });
});

test("setConversationClosed: encerrar exige desfecho válido antes de qualquer gravação", async () => {
  const msg = "Informe como o atendimento terminou.";
  assert.deepEqual(await A.setConversationClosed("c1", true), { success: false, error: msg });
  assert.deepEqual(await A.setConversationClosed("c1", true, "invalido" as never), { success: false, error: msg });
  assert.equal(env.server.log.length, 0);
});

test("setConversationClosed: encerrar devolve ao bot, zera não lidas, fecha o atendimento aberto com desfecho e nota", async () => {
  assert.deepEqual(await A.setConversationClosed("c1", true, "agendado", "  marcou terça "), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { status: "closed", unread_count: 0, assigned_to: null, is_bot_active: true, escalation_reason: null });
  const au = env.server.calls("conversation_attendances", "update")[0];
  assert.deepEqual(au.payload, { closed_at: NOW_ISO, outcome: "agendado", outcome_note: "marcou terça", closed_by: "user-1", closed_by_kind: "agent" });
  assert.deepEqual(au.filters.map((f) => f.args), [["conversation_id", "c1"], ["closed_at", null]]);
  assert.deepEqual(env.revalidated, ["/recepcao/atendimento"]);
  await A.setConversationClosed("c1", true, "spam");
  assert.equal((env.server.calls("conversation_attendances", "update")[1].payload as { outcome_note: unknown }).outcome_note, null);
});

test("setConversationClosed: sem usuário grava closed_by null; reabrir não exige desfecho nem toca no atendimento", async () => {
  resetEnv({ user: null });
  await A.setConversationClosed("c1", true, "resolvido");
  assert.equal((env.server.calls("conversation_attendances", "update")[0].payload as { closed_by: unknown }).closed_by, null);
  resetEnv();
  assert.deepEqual(await A.setConversationClosed("c1", false), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { status: "open" });
  assert.equal(env.server.calls("conversation_attendances").length, 0);
  // desfecho passado na reabertura é ignorado
  await A.setConversationClosed("c1", false, "perdido");
  assert.equal(env.server.calls("conversation_attendances").length, 0);
});

test("setConversationClosed: erro na conversa interrompe; erro no desfecho avisa mas a conversa JÁ foi encerrada (PINADO) e não revalida", async () => {
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.setConversationClosed("c1", true, "resolvido"), { success: false, error: "rls" });
  assert.equal(env.server.calls("conversation_attendances").length, 0);

  resetEnv();
  env.server.on("conversation_attendances", "update", { error: { message: "trigger" } });
  assert.deepEqual(await A.setConversationClosed("c1", true, "resolvido"), {
    success: false,
    error: "Conversa encerrada, mas o desfecho não foi registrado: trigger",
  });
  assert.equal(convUpdates().length, 1);
  assert.deepEqual(env.revalidated, []);
});

// ───────────────────────── nome, nota, leitura ─────────────────────────

test("updateConversationContactName: apara o nome, vazio vira null, não revalida", async () => {
  assert.deepEqual(await A.updateConversationContactName("c1", "  Ana  "), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { contact_name: "Ana" });
  await A.updateConversationContactName("c1", "   ");
  assert.deepEqual(convUpdates()[1].payload, { contact_name: null });
  assert.deepEqual(env.revalidated, []);
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.updateConversationContactName("c1", "x"), { success: false, error: "rls" });
});

test("saveConversationNote: grava a nota e a hora; vazia vira null", async () => {
  assert.deepEqual(await A.saveConversationNote("c1", " lembrar guia "), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { internal_note: "lembrar guia", internal_note_updated_at: NOW_ISO });
  await A.saveConversationNote("c1", "");
  assert.equal((convUpdates()[1].payload as { internal_note: unknown }).internal_note, null);
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.saveConversationNote("c1", "x"), { success: false, error: "rls" });
});

test("markConversationRead: zera não lidas", async () => {
  assert.deepEqual(await A.markConversationRead("c1"), { success: true });
  assert.deepEqual(convUpdates()[0].payload, { unread_count: 0 });
  env.server.on("twilio_conversations", "update", { error: { message: "rls" } });
  assert.deepEqual(await A.markConversationRead("c1"), { success: false, error: "rls" });
});

// ───────────────────────── respostas rápidas ─────────────────────────

test("createQuickResponse: atalho ganha a barra, autor vem da sessão, revalida", async () => {
  assert.deepEqual(await A.createQuickResponse("clin", "ola", "Saudação", "Olá!"), { success: true });
  assert.deepEqual(env.server.calls("quick_responses", "insert")[0].payload, { clinic_id: "clin", shortcut: "/ola", title: "Saudação", content_text: "Olá!", created_by: "user-1" });
  await A.createQuickResponse("clin", "/tchau", "T", "C");
  assert.equal((env.server.calls("quick_responses", "insert")[1].payload as { shortcut: string }).shortcut, "/tchau");
  assert.equal(env.revalidated.length, 2);
  resetEnv({ user: null });
  await A.createQuickResponse("clin", "x", "T", "C");
  assert.equal((env.server.calls("quick_responses", "insert")[0].payload as { created_by: unknown }).created_by, null);
  env.server.on("quick_responses", "insert", { error: { message: "dup" } });
  assert.deepEqual(await A.createQuickResponse("clin", "x", "T", "C"), { success: false, error: "dup" });
});

test("updateQuickResponse e deleteQuickResponse: filtram por id e revalidam; erro devolve mensagem", async () => {
  assert.deepEqual(await A.updateQuickResponse("q1", "T", "C"), { success: true });
  const u = env.server.calls("quick_responses", "update")[0];
  assert.deepEqual(u.payload, { title: "T", content_text: "C" });
  assert.deepEqual(filterOf(u, "eq"), ["id", "q1"]);
  assert.deepEqual(await A.deleteQuickResponse("q1"), { success: true });
  assert.deepEqual(filterOf(env.server.calls("quick_responses", "delete")[0], "eq"), ["id", "q1"]);
  assert.equal(env.revalidated.length, 2);
  env.server.on("quick_responses", "update", { error: { message: "a" } });
  env.server.on("quick_responses", "delete", { error: { message: "b" } });
  assert.deepEqual(await A.updateQuickResponse("q1", "T", "C"), { success: false, error: "a" });
  assert.deepEqual(await A.deleteQuickResponse("q1"), { success: false, error: "b" });
  assert.equal(env.revalidated.length, 2);
});
