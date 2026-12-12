// Caracterização dos primeiros passos do roteador (lib/twilio.ts): reinício do menu (0.55),
// acolhimento (0.6), oferta de avaliação (0.65), mídia a frio (0.7), retomada de handoff (0.75),
// gate humano e chave-geral do bot.
import { test, mock, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import {
  arrange,
  argsOf,
  harness,
  invokedNames,
  loadRouter,
  resetHarness,
  NOW_MS,
  NOW_ISO,
  OUT_OF_HOURS_SUFFIX,
} from "./helpers/twilio-router-harness.ts";

const { handleTwilioIncomingMessage: route } = await loadRouter();
const FROM = "whatsapp:+5511987654321";
const PHONE = "+5511987654321";
const HOUR = 3600_000;
const ago = (ms: number) => new Date(NOW_MS - ms).toISOString();
const IMG = [{ url: "https://m/a.jpg", contentType: "image/jpeg" }];

let errSpy: ReturnType<typeof mock.method>;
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

const logged = (frag: string) => harness.logs.some((l) => String(l[0]).includes(frag));

// ---------------------------------------------------------------- 0.55 reinício do menu

test("0.55: 72h de silêncio, sem sessão: manda o menu e devolve menu_inicial antes de qualquer bot", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) } });
  const res = await route({ from: FROM, body: "Oi" });
  assert.deepEqual(res, { intent: "menu_inicial", replyMessage: "MENU_TEXT" });
  assert.deepEqual(argsOf("sendMainMenu"), [[{ phone: PHONE, conversationId: "c1" }]]);
  assert.deepEqual(invokedNames(), ["getChatbotSettings", "sendMainMenu"]);
  assert.equal(harness.db.callsFor("chatbot_sessions", "update").length, 0);
});

test("0.55: sessão esquecida (fluxo velho) é zerada por completo e o menu sai", async () => {
  arrange({
    conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) },
    session: { current_step: "awaiting_has_laudo", flow: null, updated_at: ago(100 * HOUR) },
  });
  const res = await route({ from: FROM, body: "Oi" });
  const [upd] = harness.db.callsFor("chatbot_sessions", "update");
  assert.deepEqual(upd.payload, { current_step: "idle", flow: null, lead_id: null, collected_data: {}, updated_at: NOW_ISO });
  assert.deepEqual(upd.filters, [["eq", "phone_number", PHONE]]);
  assert.equal(res.intent, "menu_inicial");
});

test("0.55: sessão da oferta de avaliação (eval_offer) nunca é descartada e o fluxo segue", async () => {
  arrange({
    conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) },
    session: { current_step: "offer_waiting", flow: "eval_offer", updated_at: ago(100 * HOUR) },
    recentOutbound: true,
  });
  const res = await route({ from: FROM, body: "Oi" });
  assert.equal(harness.db.callsFor("chatbot_sessions", "update").length, 0);
  assert.equal(invokedNames().includes("sendMainMenu"), false);
  assert.equal(invokedNames()[1], "processIntakeBotStep");
  assert.equal(res.intent, "atendimento_geral");
});

test("0.55: sessão mexida há pouco (< 48h) não é descartada", async () => {
  arrange({
    conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) },
    session: { current_step: "awaiting_has_laudo", flow: null, updated_at: ago(2 * HOUR) },
    recentOutbound: true,
  });
  await route({ from: FROM, body: "Oi" });
  assert.equal(harness.db.callsFor("chatbot_sessions", "update").length, 0);
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("0.55: com menos de 48h de silêncio não reinicia", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(47 * HOUR) }, recentOutbound: true });
  await route({ from: FROM, body: "Oi" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
  assert.equal(invokedNames()[0], "processIntakeBotStep");
});

test("0.55: primeiro contato (last_inbound_at null) não conta como silêncio", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: null }, recentOutbound: true });
  await route({ from: FROM, body: "Oi" });
  assert.equal(invokedNames()[0], "processIntakeBotStep");
});

test("0.55: toque em botão ou lista é resposta a nós: não reinicia", async () => {
  for (const extra of [{ buttonPayload: "SIM" }, { listId: "opt1" }]) {
    resetHarness();
    arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) }, recentOutbound: true });
    await route({ from: FROM, body: "Quero agendar", ...extra });
    assert.equal(invokedNames().includes("sendMainMenu"), false);
    assert.equal(invokedNames().includes("processIntakeBotStep"), true);
  }
});

test("0.55: mensagem com anexo não reinicia (o documento segue para o bot dono)", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) }, recentOutbound: true });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url, mediaContentType0: "image/jpeg" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
  assert.equal(invokedNames()[0], "processIntakeBotStep");
});

test("0.55: clínica falou depois do silêncio (< 48h): é resposta a nós, não reinicia", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) }, lastOutboundAt: ago(2 * HOUR), recentOutbound: true });
  await route({ from: FROM, body: "Quero agendar" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("0.55: conversa com humano (is_bot_active=false) nunca reinicia o menu", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false, last_inbound_at: ago(72 * HOUR) } });
  const res = await route({ from: FROM, body: "Oi" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
  assert.equal(res.intent, "human_handled");
});

test("0.55: chave-geral do bot desligada: não reinicia e o gate geral devolve human_handled", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) } });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: false, greetingFallback: "" });
  const res = await route({ from: FROM, body: "Oi" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
  assert.deepEqual(res, { replyMessage: "", intent: "human_handled" });
  assert.deepEqual(argsOf("notifyStaffOfConversation"), [["c1"]]);
});

test("0.55: falha ao carregar settings só loga e o pipeline segue", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) }, recentOutbound: true });
  let n = 0;
  harness.impl.getChatbotSettings = async () => {
    if (n++ === 0) throw new Error("settings off");
    return { botEnabled: true, greetingFallback: "" };
  };
  const res = await route({ from: FROM, body: "Oi" });
  assert.ok(logged("Menu Reset Error"));
  assert.equal(invokedNames().includes("processIntakeBotStep"), true);
  assert.equal(res.intent, "atendimento_geral");
});

test("0.55: falha ao enviar o menu só loga e o pipeline segue (usuário não vê o menu)", async () => {
  arrange({ conversation: { id: "c1", last_inbound_at: ago(72 * HOUR) }, recentOutbound: true });
  harness.impl.sendMainMenu = async () => {
    throw new Error("twilio down");
  };
  const res = await route({ from: FROM, body: "Oi" });
  assert.ok(logged("Menu Reset Error"));
  assert.equal(res.intent, "atendimento_geral");
});

// ---------------------------------------------------------------- 0.6 acolhimento (intake)

test("0.6: acolhimento tratou: devolve acolhimento_plano_saude e para o pipeline", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "Qual o plano?" });
  const res = await route({ from: FROM, body: "Unimed", media: undefined });
  assert.deepEqual(res, { intent: "acolhimento_plano_saude", replyMessage: "Qual o plano?" });
  assert.deepEqual(argsOf("processIntakeBotStep"), [[{ from: FROM, body: "Unimed", media: undefined }]]);
  assert.deepEqual(invokedNames(), ["processIntakeBotStep"]);
});

test("0.6: paciente cadastrado que manda anexo ao acolhimento: espelha na aba Documentos", async () => {
  arrange({
    conversation: { id: "c1", kind: "patient", patient_id: "p1" },
    guardian: { id: "g1", patient_id: "p1", phone: "11987654321" },
    session: { current_step: "intake_pending_supervisor" },
  });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "ok" });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.deepEqual(argsOf("mirrorWhatsappMediaToPatient"), [[{ from: FROM, media: IMG }]]);
});

test("0.6: em intake_awaiting_documents o arquivo é do lead e NÃO é espelhado no paciente", async () => {
  arrange({
    conversation: { id: "c1", kind: "patient", patient_id: "p1" },
    guardian: { id: "g1", patient_id: "p1", phone: "11987654321" },
    session: { current_step: "intake_awaiting_documents" },
  });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "ok" });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.deepEqual(argsOf("mirrorWhatsappMediaToPatient"), []);
});

test("0.6: lead desconhecido com anexo: nada é espelhado", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "ok" });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.deepEqual(argsOf("mirrorWhatsappMediaToPatient"), []);
});

test("0.6: roda mesmo com humano na conversa e não avisa a equipe nem passa pelo gate", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "ok" });
  const res = await route({ from: FROM, body: "Unimed" });
  assert.equal(res.intent, "acolhimento_plano_saude");
  assert.deepEqual(argsOf("notifyStaffOfConversation"), []);
});

test("0.6: falha do bot de acolhimento só loga e o próximo passo (oferta) roda", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processIntakeBotStep = async () => {
    throw new Error("intake bug");
  };
  const res = await route({ from: FROM, body: "x" });
  assert.ok(logged("Intake Bot Error"));
  assert.equal(invokedNames()[1], "processEvaluationOfferStep");
  assert.equal(res.intent, "atendimento_geral");
});

// ---------------------------------------------------------------- 0.65 oferta de avaliação

test("0.65: oferta tratou: intent oferta_primeira_avaliacao, com botão/lista repassados", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processEvaluationOfferStep = async () => ({ handled: true, replyMessage: "Horário confirmado" });
  const res = await route({ from: FROM, body: "1", buttonPayload: "slot1", listId: "L1" });
  assert.deepEqual(res, { intent: "oferta_primeira_avaliacao", replyMessage: "Horário confirmado" });
  assert.deepEqual(argsOf("processEvaluationOfferStep"), [[{ from: FROM, body: "1", buttonPayload: "slot1", listId: "L1" }]]);
  assert.deepEqual(invokedNames(), ["processIntakeBotStep", "processEvaluationOfferStep"]);
});

test("0.65: acolhimento vem ANTES da oferta; se o acolhimento trata, a oferta nem roda", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "a" });
  harness.impl.processEvaluationOfferStep = async () => ({ handled: true, replyMessage: "b" });
  const res = await route({ from: FROM, body: "x" });
  assert.equal(res.intent, "acolhimento_plano_saude");
  assert.equal(invokedNames().includes("processEvaluationOfferStep"), false);
});

test("0.65: roda com humano na conversa (a sessão só existe com a oferta viva)", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.processEvaluationOfferStep = async () => ({ handled: true, replyMessage: "ok" });
  const res = await route({ from: FROM, body: "1" });
  assert.equal(res.intent, "oferta_primeira_avaliacao");
  assert.deepEqual(argsOf("notifyStaffOfConversation"), []);
});

test("0.65: paciente com anexo tratado pela oferta também espelha o documento", async () => {
  arrange({
    conversation: { id: "c1", kind: "patient", patient_id: "p1" },
    guardian: { id: "g1", patient_id: "p1", phone: "11987654321" },
  });
  harness.impl.processEvaluationOfferStep = async () => ({ handled: true, replyMessage: "ok" });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(argsOf("mirrorWhatsappMediaToPatient").length, 1);
});

test("0.65: falha da oferta só loga e o pipeline continua", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processEvaluationOfferStep = async () => {
    throw new Error("offer bug");
  };
  const res = await route({ from: FROM, body: "x" });
  assert.ok(logged("Evaluation Offer Bot Error"));
  assert.equal(res.intent, "atendimento_geral");
});

// ---------------------------------------------------------------- 0.7 mídia a frio

test("0.7: anexo que nenhum bot espera é guardado e devolve cadastro_documentos", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.handleColdWhatsappMedia = async () => ({ replyMessage: "Recebido! 📄" });
  const res = await route({ from: FROM, body: "segue", media: IMG, mediaUrl0: IMG[0].url });
  assert.deepEqual(res, { intent: "cadastro_documentos", replyMessage: "Recebido! 📄" });
  assert.deepEqual(argsOf("handleColdWhatsappMedia"), [
    [{ from: FROM, body: "segue", media: IMG, botActive: true, awaitingAttachmentDirectly: false, knownPatient: false }],
  ]);
});

test("0.7: knownPatient true e botActive false repassados à ingestão (roda com humano, em silêncio quando o bot devolve vazio)", async () => {
  arrange({
    conversation: { id: "c1", kind: "patient", patient_id: "p1", is_bot_active: false },
    guardian: { id: "g1", patient_id: "p1", phone: "11987654321" },
  });
  harness.impl.handleColdWhatsappMedia = async () => ({ replyMessage: "" });
  const res = await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  const [args] = argsOf("handleColdWhatsappMedia");
  assert.equal((args[0] as { knownPatient: boolean }).knownPatient, true);
  assert.equal((args[0] as { botActive: boolean }).botActive, false);
  assert.deepEqual(res, { intent: "cadastro_documentos", replyMessage: "" });
});

test("0.7: etapas em que outro bot espera anexo marcam awaitingAttachmentDirectly", async () => {
  const awaiting = [
    "awaiting_documents",
    "awaiting_laudo",
    "awaiting_carteirinha",
    "awaiting_documento_identidade",
    "awaiting_has_laudo",
    "awaiting_has_guia",
    "awaiting_laudo_pdf",
    "awaiting_guia_pdf",
    "awaiting_carteirinha_frente",
    "awaiting_carteirinha_verso",
    "awaiting_card_number",
    "intake_qualquer_coisa",
  ];
  for (const step of awaiting) {
    resetHarness();
    arrange({ conversation: { id: "c1" }, session: { current_step: step } });
    await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
    const [args] = argsOf("handleColdWhatsappMedia");
    assert.equal((args[0] as { awaitingAttachmentDirectly: boolean }).awaitingAttachmentDirectly, true, step);
  }
});

test("0.7: etapas que não esperam anexo (idle, pergunta de texto, sem sessão) não marcam", async () => {
  for (const session of [{ current_step: "idle" }, { current_step: "awaiting_child_name" }, null]) {
    resetHarness();
    arrange({ conversation: { id: "c1" }, session });
    await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
    const [args] = argsOf("handleColdWhatsappMedia");
    assert.equal((args[0] as { awaitingAttachmentDirectly: boolean }).awaitingAttachmentDirectly, false);
  }
});

test("0.7: falha ao ler a sessão vira awaitingAttachmentDirectly=false (engole o erro)", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.db.failOn("chatbot_sessions", "select");
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  const [args] = argsOf("handleColdWhatsappMedia");
  assert.equal((args[0] as { awaitingAttachmentDirectly: boolean }).awaitingAttachmentDirectly, false);
});

test("0.7: sem anexo a ingestão a frio nem é chamada", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "oi" });
  assert.equal(invokedNames().includes("handleColdWhatsappMedia"), false);
});

test("0.7: se a ingestão devolve null o pipeline segue (humano: human_handled)", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  const res = await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(res.intent, "human_handled");
});

test("0.7: falha da ingestão só loga; o usuário não recebe nada de errado e o pipeline segue", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.handleColdWhatsappMedia = async () => {
    throw new Error("storage down");
  };
  const res = await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.ok(logged("Cold Media Ingest Error"));
  assert.deepEqual(res, { replyMessage: "", intent: "human_handled" });
});

// ---------------------------------------------------------------- 0.75 retomada de handoff

test("0.75: resposta ao convite de retomada devolve o intent do próprio handler", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.handleResumeReply = async () => ({ handled: true, intent: "retomada_sim", replyMessage: "Vamos continuar" });
  const res = await route({ from: FROM, body: "SIM" });
  assert.deepEqual(res, { intent: "retomada_sim", replyMessage: "Vamos continuar" });
  assert.deepEqual(argsOf("handleResumeReply"), [[{ conversationId: "c1", phone: PHONE, body: "SIM" }]]);
});

test("0.75: roda ANTES do gate humano (o bot ainda está desligado quando o lead responde)", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.handleResumeReply = async () => ({ handled: true, intent: "retomada_sim", replyMessage: "ok" });
  const res = await route({ from: FROM, body: "SIM" });
  assert.equal(res.intent, "retomada_sim");
  assert.deepEqual(argsOf("notifyStaffOfConversation"), []);
});

test("0.75: não roda com anexo nem com corpo em branco", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "  " });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(invokedNames().includes("handleResumeReply"), false);
});

test("0.75: anexo com legenda de texto também não aciona a retomada", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.handleResumeReply = async () => ({ handled: true, intent: "retomada_sim", replyMessage: "ok" });
  const res = await route({ from: FROM, body: "SIM", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(invokedNames().includes("handleResumeReply"), false);
  assert.notEqual(res.intent, "retomada_sim");
});

test("0.75: handled=false ou null seguem o pipeline; falha só loga", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.handleResumeReply = async () => ({ handled: false });
  assert.equal((await route({ from: FROM, body: "oi" })).intent, "atendimento_geral");
  harness.impl.handleResumeReply = async () => {
    throw new Error("resume bug");
  };
  assert.equal((await route({ from: FROM, body: "oi2" })).intent, "atendimento_geral");
  assert.ok(logged("Handoff Resume Reply Error"));
});

// ---------------------------------------------------------------- gate humano / chave-geral

test("humano na conversa: avisa a equipe e responde só fato fixo quando existir", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false, kind: "lead" } });
  const fact = { replyMessage: "Rua X, 100", intent: "fato_fixo" };
  harness.impl.answerFixedFactWhileHumanHandling = async () => fact;
  const res = await route({ from: FROM, body: "qual o endereço?" });
  assert.equal(res, fact);
  assert.deepEqual(argsOf("notifyStaffOfConversation"), [["c1"]]);
  assert.deepEqual(argsOf("answerFixedFactWhileHumanHandling"), [[{ body: "qual o endereço?", conversationId: "c1", conversationKind: "lead" }]]);
  assert.deepEqual(argsOf("getChatbotSettings"), [["c0000000-0000-0000-0000-000000000001"]]);
});

test("humano na conversa sem fato fixo: silêncio human_handled; nenhum bot de fluxo roda", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  const res = await route({ from: FROM, body: "oi" });
  assert.deepEqual(res, { replyMessage: "", intent: "human_handled" });
  for (const n of ["processWelcomeMenuStep", "processAbsenceBotStep", "processPreAnamnesisStep", "processAnamnesisChatbotStep", "processFaqBotStep"]) {
    assert.equal(invokedNames().includes(n as never), false, n);
  }
});

test("humano na conversa com chave-geral desligada: nem tenta fato fixo", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: false });
  const res = await route({ from: FROM, body: "endereço?" });
  assert.equal(res.intent, "human_handled");
  assert.equal(invokedNames().includes("answerFixedFactWhileHumanHandling"), false);
});

test("humano: falha no fato fixo só loga e fica o silêncio human_handled", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.answerFixedFactWhileHumanHandling = async () => {
    throw new Error("faq down");
  };
  const res = await route({ from: FROM, body: "endereço?" });
  assert.ok(logged("Fixed Fact While Human Error"));
  assert.deepEqual(res, { replyMessage: "", intent: "human_handled" });
});

test("PINADO: falha ao avisar a equipe (fora de try interno) cai no fail-closed pipeline_error", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  harness.impl.notifyStaffOfConversation = async () => {
    throw new Error("push down");
  };
  const res = await route({ from: FROM, body: "oi" });
  assert.deepEqual(res, { replyMessage: "", intent: "pipeline_error" });
});

test("chave-geral do bot desligada (conversa sem humano): avisa a equipe e devolve human_handled", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: false });
  const res = await route({ from: FROM, body: "oi" });
  assert.deepEqual(res, { replyMessage: "", intent: "human_handled" });
  assert.deepEqual(argsOf("notifyStaffOfConversation"), [["c1"]]);
  assert.equal(invokedNames().includes("processWelcomeMenuStep"), false);
});

test("falha ao carregar settings no gate geral: fail-closed pipeline_error (sem resposta)", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.getChatbotSettings = async () => {
    throw new Error("settings down");
  };
  const res = await route({ from: FROM, body: "oi" });
  assert.deepEqual(res, { replyMessage: "", intent: "pipeline_error" });
});

test("PINADO: acolhimento, oferta e mídia a frio rodam ANTES do gate, então funcionam com bot pausado", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: false });
  harness.impl.processIntakeBotStep = async () => ({ handled: true, replyMessage: "acolhido" });
  const res = await route({ from: FROM, body: "Unimed" });
  assert.equal(res.intent, "acolhimento_plano_saude");
  assert.deepEqual(argsOf("notifyStaffOfConversation"), []);
});
