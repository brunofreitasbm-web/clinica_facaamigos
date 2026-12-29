// Caracterização dos passos finais do roteador (lib/twilio.ts): nota de voz (0.8), menu (0.9),
// faltas (0.4), pré-anamnese (0.5), anamnese, pedido de humano (1.4), saudação (1.5), FAQ (2),
// fallback (3) e a ORDEM completa dos passos.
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
  OUT_OF_HOURS_SUFFIX,
} from "./helpers/twilio-router-harness.ts";
import { AUDIO_NOT_SUPPORTED_REPLY } from "../lib/whatsapp-media-pure.ts";
import { INITIAL_GREETING_REPLY, SITE_PREFILL_REPLIES, GREETING_REPEAT_WINDOW_MS } from "../lib/greeting-pure.ts";
import { CLINIC_NAME } from "../lib/clinic-identity.ts";

const { handleTwilioIncomingMessage: route } = await loadRouter();
const FROM = "whatsapp:+5511987654321";
const PHONE = "+5511987654321";
const DEV = "c0000000-0000-0000-0000-000000000001";
const IMG = [{ url: "https://m/a.jpg", contentType: "image/jpeg" }];
const AUDIO = [{ url: "https://m/a.ogg", contentType: "audio/ogg" }];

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
const FALLBACK_SHORT = "Não consegui responder agora. 💙 Para ver as opções, responda *MENU*.";

// ---------------------------------------------------------------- 0.8 nota de voz

test("0.8: nota de voz sem texto: aviso fixo audio_nao_suportado (depois da ingestão a frio)", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "", media: AUDIO, mediaUrl0: AUDIO[0].url, mediaContentType0: "audio/ogg" });
  assert.deepEqual(res, { intent: "audio_nao_suportado", replyMessage: AUDIO_NOT_SUPPORTED_REPLY });
  assert.deepEqual(invokedNames(), ["processIntakeBotStep", "processEvaluationOfferStep", "handleColdWhatsappMedia", "getChatbotSettings"]);
});

test("0.8: áudio só com mediaUrl0/mediaContentType0 (sem lista media) também é detectado", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "", mediaUrl0: AUDIO[0].url, mediaContentType0: "audio/mpeg" });
  assert.equal(res.intent, "audio_nao_suportado");
});

test("0.8: áudio com legenda de texto segue o fluxo normal (não é só áudio)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  const res = await route({ from: FROM, body: "olha", media: AUDIO, mediaUrl0: AUDIO[0].url, mediaContentType0: "audio/ogg" });
  assert.notEqual(res.intent, "audio_nao_suportado");
});

test("0.8: PINADO: com humano na conversa a nota de voz fica em silêncio (o aviso só vale com o bot ativo)", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  const res = await route({ from: FROM, body: "", media: AUDIO, mediaUrl0: AUDIO[0].url, mediaContentType0: "audio/ogg" });
  assert.equal(res.intent, "human_handled");
});

// ---------------------------------------------------------------- 0.9 menu

test("0.9: menu tratou a escolha: devolve o intent do próprio menu e para", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processWelcomeMenuStep = async () => ({ handled: true, intent: "menu_convenios", replyMessage: "Convênios..." });
  const res = await route({ from: FROM, body: "2", listId: "L2", buttonPayload: "B" });
  assert.deepEqual(res, { intent: "menu_convenios", replyMessage: "Convênios..." });
  assert.deepEqual(argsOf("processWelcomeMenuStep"), [[{ from: FROM, body: "2", listId: "L2", buttonPayload: "B", conversationId: "c1" }]]);
  assert.equal(invokedNames().includes("processFaqBotStep"), false);
});

test("0.9: com anexo o menu não é consultado", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "1", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(invokedNames().includes("processWelcomeMenuStep"), false);
});

test("0.9: falha do menu só loga e os demais bots seguem (FAQ responde)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processWelcomeMenuStep = async () => {
    throw new Error("menu bug");
  };
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "resposta" });
  const res = await route({ from: FROM, body: "quanto custa" });
  assert.ok(logged("Welcome Menu Error"));
  assert.equal(res.intent, "faq");
});

// ---------------------------------------------------------------- 0.4 faltas (roda depois do menu)

test("faltas: sessão absence_* tratada devolve remarcacao_falta com o telefone, o texto e a sessão", async () => {
  const session = { current_step: "absence_ask_reason", collected_data: { a: 1 } };
  arrange({ conversation: { id: "c1" }, session });
  harness.impl.processAbsenceBotStep = async () => ({ handled: true, replyMessage: "Quer remarcar?" });
  const res = await route({ from: FROM, body: "sim" });
  assert.deepEqual(res, { intent: "remarcacao_falta", replyMessage: "Quer remarcar?" });
  assert.deepEqual(argsOf("processAbsenceBotStep"), [[PHONE, "sim", session]]);
});

test("faltas: roda DEPOIS do menu (0.9) e antes da pré-anamnese", async () => {
  arrange({ conversation: { id: "c1" }, session: { current_step: "absence_x", collected_data: {} } });
  harness.impl.processAbsenceBotStep = async () => ({ handled: true, replyMessage: "ok" });
  await route({ from: FROM, body: "sim" });
  const names = invokedNames();
  assert.ok(names.indexOf("processWelcomeMenuStep") < names.indexOf("processAbsenceBotStep"));
  assert.equal(names.includes("processPreAnamnesisStep"), false);
});

test("faltas: se o menu trata primeiro, a sessão de falta não é consultada", async () => {
  arrange({ conversation: { id: "c1" }, session: { current_step: "absence_x", collected_data: {} } });
  harness.impl.processWelcomeMenuStep = async () => ({ handled: true, intent: "menu_x", replyMessage: "m" });
  const res = await route({ from: FROM, body: "1" });
  assert.equal(res.intent, "menu_x");
  assert.equal(invokedNames().includes("processAbsenceBotStep"), false);
});

test("faltas: sessão que não começa com absence_ não aciona o bot de faltas", async () => {
  arrange({ conversation: { id: "c1" }, session: { current_step: "idle", collected_data: {} }, recentOutbound: true });
  await route({ from: FROM, body: "sim" });
  assert.equal(invokedNames().includes("processAbsenceBotStep"), false);
});

test("faltas: bot devolve handled=false ou falha: só loga e a pré-anamnese roda", async () => {
  arrange({ conversation: { id: "c1" }, session: { current_step: "absence_x", collected_data: {} }, recentOutbound: true });
  harness.impl.processAbsenceBotStep = async () => ({ handled: false });
  await route({ from: FROM, body: "sim" });
  assert.equal(invokedNames().includes("processPreAnamnesisStep"), true);
  resetHarness();
  arrange({ conversation: { id: "c1" }, session: { current_step: "absence_x", collected_data: {} }, recentOutbound: true });
  harness.impl.processAbsenceBotStep = async () => {
    throw new Error("absence bug");
  };
  await route({ from: FROM, body: "sim" });
  assert.ok(logged("Absence Bot Error"));
  assert.equal(invokedNames().includes("processPreAnamnesisStep"), true);
});

test("faltas: falha ao ler a sessão (select) só loga e o pipeline segue", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  // o passo 0 não lê chatbot_sessions sem mídia/reset; a primeira leitura é a do bot de faltas
  harness.db.failOn("chatbot_sessions", "select");
  const res = await route({ from: FROM, body: "oi" });
  assert.ok(logged("Absence Bot Error"));
  assert.equal(res.intent, "atendimento_geral");
});

// ---------------------------------------------------------------- 0.5 pré-anamnese e anamnese

test("0.5: pré-anamnese tratou: pre_anamnese_assincrona (recebe botão), antes da anamnese", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processPreAnamnesisStep = async () => ({ handled: true, replyMessage: "Pergunta 1" });
  const res = await route({ from: FROM, body: "ok", buttonPayload: "B1" });
  assert.deepEqual(res, { intent: "pre_anamnese_assincrona", replyMessage: "Pergunta 1" });
  assert.deepEqual(argsOf("processPreAnamnesisStep"), [[{ from: FROM, body: "ok", buttonPayload: "B1" }]]);
  assert.equal(invokedNames().includes("processAnamnesisChatbotStep"), false);
});

test("0.5: falha da pré-anamnese só loga e a anamnese roda", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processPreAnamnesisStep = async () => {
    throw new Error("pre bug");
  };
  await route({ from: FROM, body: "x" });
  assert.ok(logged("Pre-Anamnesis Bot Error"));
  assert.equal(invokedNames().includes("processAnamnesisChatbotStep"), true);
});

test("anamnese tratou: agendamento_anamnese; recebe mídia e conversationId; sem escalar por padrão", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "Próxima pergunta" });
  const res = await route({ from: FROM, body: "AGENDAR", mediaUrl0: "u", mediaContentType0: "image/png", media: [{ url: "u", contentType: "image/png" }] });
  // mídia presente: a ingestão a frio devolve null (default) e o fluxo chega à anamnese
  assert.deepEqual(res, { intent: "agendamento_anamnese", replyMessage: "Próxima pergunta" });
  assert.deepEqual(argsOf("processAnamnesisChatbotStep"), [
    [{ from: FROM, body: "AGENDAR", mediaUrl0: "u", mediaContentType0: "image/png", media: [{ url: "u", contentType: "image/png" }], conversationId: "c1" }],
  ]);
  assert.equal(invokedNames().includes("escalateConversation"), false);
});

test("anamnese pediu humano: escala a conversa (pediu_humano, com o resume) e ainda devolve a resposta", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "Chamei a equipe", escalate: true, resume: { step: "awaiting_laudo" } });
  const res = await route({ from: FROM, body: "atendente" });
  assert.deepEqual(argsOf("escalateConversation"), [["c1", "pediu_humano", { step: "awaiting_laudo" }]]);
  assert.deepEqual(res, { intent: "agendamento_anamnese", replyMessage: "Chamei a equipe" });
});

test("anamnese escalate sem resume escala com null", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "x", escalate: true });
  await route({ from: FROM, body: "atendente" });
  assert.deepEqual(argsOf("escalateConversation"), [["c1", "pediu_humano", null]]);
});

test("anamnese: falha ao escalar cai no catch: só loga e o pipeline segue para o próximo passo (a resposta se perde)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "x", escalate: true });
  harness.impl.escalateConversation = async () => {
    throw new Error("escalate down");
  };
  const res = await route({ from: FROM, body: "atendente" });
  assert.ok(logged("Anamnesis Bot Error"));
  // PINADO: a resposta do bot de anamnese é descartada quando o escalonamento falha
  assert.notEqual(res.replyMessage, "x");
});

test("anamnese: handled=false ou falha seguem para o pedido de humano e o FAQ", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processAnamnesisChatbotStep = async () => {
    throw new Error("anam bug");
  };
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r", concluded: false });
  const res = await route({ from: FROM, body: "dúvida" });
  assert.ok(logged("Anamnesis Bot Error"));
  assert.equal(res.intent, "faq");
});

// ---------------------------------------------------------------- 1.4 pedido de humano

test("1.45: cita IASEP: aviso de agenda lotada na hora, antes do menu e da IA", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "Olá, vocês atendem IASEP?" });
  assert.equal(res.intent, "aviso_agenda_iasep");
  assert.match(res.replyMessage, /4 de janeiro de 2027/);
  assert.equal(invokedNames().includes("processFaqBotStep"), false);
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("1.45: responder IASEP à pergunta do plano avisa e tira a sessão da etapa do plano (só dela)", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "IASEP" });
  assert.equal(res.intent, "aviso_agenda_iasep");
  const [update] = harness.db.callsFor("chatbot_sessions", "update");
  assert.equal((update.payload as { current_step: string }).current_step, "idle");
  assert.ok(update.filters.some((f) => f[0] === "eq" && f[1] === "phone_number" && f[2] === PHONE));
  assert.ok(update.filters.some((f) => f[0] === "in" && f[1] === "current_step" && (f[2] as string[]).includes("awaiting_plan")));
});

test("anamnese: o intent devolvido pelo bot (menu Particular, aviso do IASEP) é o que fica gravado", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "m", intent: "menu_particular" });
  assert.deepEqual(await route({ from: FROM, body: "4" }), { intent: "menu_particular", replyMessage: "m" });
});

test("1.45: aviso sai uma vez por conversa; na segunda menção segue o fluxo normal", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.db.on("messages", "select", (call) =>
    call.filters.some((f) => f[0] === "eq" && f[2] === "aviso_agenda_iasep") ? { data: [{ id: "m9" }] } : { data: [{ id: "m1" }] },
  );
  const res = await route({ from: FROM, body: "e o plano IASEP?" });
  assert.notEqual(res.intent, "aviso_agenda_iasep");
});

test("1.45: conversa já ligada ao IASEP (plano detectado) também recebe o aviso", async () => {
  arrange({ conversation: { id: "c1", insurer_id: "ins-1" } as never });
  harness.db.on("insurers", "select", { data: { name: "IASEP" } });
  const res = await route({ from: FROM, body: "quero marcar" });
  assert.equal(res.intent, "aviso_agenda_iasep");
});

test("1.45: conversa ligada ao IASEP recebe o aviso mesmo escolhendo uma opção do menu", async () => {
  arrange({ conversation: { id: "c1", insurer_id: "ins-1" } as never });
  harness.db.on("insurers", "select", { data: { name: "IASEP" } });
  harness.impl.processWelcomeMenuStep = async () => ({ handled: true, intent: "menu_outros", replyMessage: "outros" });
  const res = await route({ from: FROM, body: "Outros assuntos", listId: "menu_outros" });
  assert.equal(res.intent, "aviso_agenda_iasep");
  assert.equal(invokedNames().includes("processWelcomeMenuStep"), false);
});

// Última mensagem do bot com este intent; a clínica respondeu há pouco (sem menu de boas-vindas).
function lastBotIntentIs(intent: string) {
  harness.db.on("messages", "select", (call) => {
    if (call.filters.some((f) => f[0] === "eq" && f[1] === "sender_type")) return { data: [{ intent }] };
    if (call.filters.some((f) => f[0] === "gte")) return { data: [{ id: "m1" }] };
    return { data: [] };
  });
}

test("1.44: depois do aviso do IASEP, digitar 1 pede os dados da criança", async () => {
  arrange({ conversation: { id: "c1" } });
  lastBotIntentIs("aviso_agenda_iasep");
  const res = await route({ from: FROM, body: "1" });
  assert.equal(res.intent, "lista_espera_iasep_coleta");
  assert.match(res.replyMessage, /nome e idade da criança/);
  assert.equal(invokedNames().includes("processFaqBotStep"), false);
});

test("1.44: quem responde o aviso antigo com LISTA DE ESPERA também entra no fluxo", async () => {
  arrange({ conversation: { id: "c1" } });
  lastBotIntentIs("aviso_agenda_iasep");
  const res = await route({ from: FROM, body: "Lista de espera" });
  assert.equal(res.intent, "lista_espera_iasep_coleta");
});

test("1.44: os dados da criança entram na lista de espera, sem escalar", async () => {
  arrange({ conversation: { id: "c1", clinic_id: DEV } as never });
  lastBotIntentIs("lista_espera_iasep_coleta");
  const res = await route({ from: FROM, body: "Maria, 5 anos, fono" });
  assert.equal(res.intent, "lista_espera_iasep_registrada");
  assert.match(res.replyMessage, /lista de espera do IASEP/);
  const inserts = harness.db.callsFor("whatsapp_waitlist", "insert");
  assert.equal(inserts.length, 1);
  assert.deepEqual(inserts[0].payload, {
    clinic_id: DEV,
    conversation_id: "c1",
    phone_e164: "5511987654321",
    plan_label: "IASEP",
    details: "Maria, 5 anos, fono",
  });
  assert.equal(invokedNames().includes("escalateConversation"), false);
});

test("1.44: família que já está na espera tem os dados completados, sem linha nova", async () => {
  arrange({ conversation: { id: "c1", clinic_id: DEV } as never });
  lastBotIntentIs("lista_espera_iasep_coleta");
  harness.db.on("whatsapp_waitlist", "select", { data: [{ id: "w1", details: "Maria, 5 anos" }] });
  await route({ from: FROM, body: "fono e TO" });
  assert.equal(harness.db.callsFor("whatsapp_waitlist", "insert").length, 0);
  const updates = harness.db.callsFor("whatsapp_waitlist", "update");
  assert.equal(updates.length, 1);
  assert.equal((updates[0].payload as { details: string }).details, "Maria, 5 anos\nfono e TO");
});

test("1.44: sem conseguir gravar na lista, a conversa vai para a equipe com motivo lista de espera", async () => {
  arrange({ conversation: { id: "c1", clinic_id: DEV } as never });
  lastBotIntentIs("lista_espera_iasep_coleta");
  harness.db.on("whatsapp_waitlist", "select", { error: { message: "relation does not exist" } });
  const res = await route({ from: FROM, body: "Maria, 5 anos, fono" });
  assert.equal(res.intent, "lista_espera_iasep_registrada");
  assert.deepEqual(argsOf("escalateConversation"), [["c1", "lista_espera", null]]);
});

test("1.44: outra resposta ao aviso (não é 1) segue o fluxo de antes", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  lastBotIntentIs("aviso_agenda_iasep");
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r" });
  const res = await route({ from: FROM, body: "qual o endereço?" });
  assert.equal(res.intent, "faq");
});

test("1.45: paciente com IASEP no cadastro, no meio da anamnese, recebe o aviso antes do bot de anamnese", async () => {
  arrange({ conversation: { id: "c1" }, guardian: { id: "g1", patient_id: "p1", phone: PHONE } });
  harness.db.on("patient_insurance", "select", { data: [{ is_private: false, insurers: { name: "IASEP" } }] });
  harness.impl.processAnamnesisChatbotStep = async () => ({ handled: true, replyMessage: "anamnese" });
  const res = await route({ from: FROM, body: "oi, mandei os documentos" });
  assert.equal(res.intent, "aviso_agenda_iasep");
  assert.equal(invokedNames().includes("processAnamnesisChatbotStep"), false);
});

test("1.4: frase pedindo atendente escala e responde fixo (em horário comercial sem sufixo)", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "queria falar com alguém sobre a guia" });
  assert.deepEqual(argsOf("escalateConversation"), [["c1", "pediu_humano", null]]);
  assert.deepEqual(argsOf("isWithinBusinessHoursNow"), [[DEV]]);
  assert.deepEqual(res, {
    intent: "pediu_humano",
    replyMessage: "Certo! 💙 Chamei a nossa equipe, que continua o atendimento por aqui em horário comercial.",
  });
});

test("1.4: fora do horário acrescenta o sufixo de fora de horário", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.isWithinBusinessHoursNow = async () => false;
  const res = await route({ from: FROM, body: "quero falar com um atendente" });
  assert.equal(res.intent, "pediu_humano");
  assert.ok(res.replyMessage.endsWith(OUT_OF_HOURS_SUFFIX));
});

test("1.4: roda antes da saudação: contato novo que pede atendente NÃO recebe o menu", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: "preciso falar com uma pessoa" });
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("1.4: mensagem com anexo não aciona o pedido de humano", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "quero falar com um atendente", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(invokedNames().includes("escalateConversation"), false);
});

test("1.4: elogio ao atendimento não é pedido de humano", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "o atendente me ajudou muito, obrigada" });
  assert.equal(invokedNames().includes("escalateConversation"), false);
});

test("1.4: falha ao escalar só loga e o pipeline segue (contato novo cai no menu)", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.escalateConversation = async () => {
    throw new Error("escalate down");
  };
  const res = await route({ from: FROM, body: "quero falar com um atendente" });
  assert.ok(logged("Human Request Error"));
  assert.equal(res.intent, "menu_inicial");
});

// ---------------------------------------------------------------- 1.5 saudação / menu

test("1.5: contato novo (lead) sem resposta recente da clínica recebe o menu, qualquer que seja o texto", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "quanto custa a avaliação?" });
  assert.deepEqual(res, { intent: "menu_inicial", replyMessage: "MENU_TEXT" });
  assert.deepEqual(argsOf("sendMainMenu"), [[{ phone: PHONE, conversationId: "c1" }]]);
  assert.equal(invokedNames().includes("processFaqBotStep"), false);
});

test("1.5: consulta de resposta recente usa janela de 6h, direção outbound e a conversa", async () => {
  arrange({ conversation: { id: "c1" } });
  await route({ from: FROM, body: "oi" });
  const q = harness.db.callsFor("messages", "select").find((c) => c.filters.some((f) => f[0] === "gte"))!;
  assert.ok(q.filters.some((f) => f[0] === "eq" && f[1] === "conversation_id" && f[2] === "c1"));
  assert.ok(q.filters.some((f) => f[0] === "eq" && f[1] === "direction" && f[2] === "outbound"));
  assert.deepEqual(q.filters.find((f) => f[0] === "gte"), ["gte", "sent_at", new Date(NOW_MS - GREETING_REPEAT_WINDOW_MS).toISOString()]);
});

test("1.5: paciente com pergunta (não saudação) não recebe menu: vai ao FAQ", async () => {
  arrange({ conversation: { id: "c1", kind: "patient", patient_id: "p1" }, guardian: { id: "g1", patient_id: "p1", phone: "11987654321" } });
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r" });
  const res = await route({ from: FROM, body: "qual o horário de quinta?" });
  assert.equal(res.intent, "faq");
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("1.5: paciente com saudação pura e sem resposta recente recebe o menu", async () => {
  arrange({ conversation: { id: "c1", kind: "patient", patient_id: "p1" }, guardian: { id: "g1", patient_id: "p1", phone: "11987654321" } });
  const res = await route({ from: FROM, body: "Bom dia!" });
  assert.equal(res.intent, "menu_inicial");
});

test("1.5: com resposta recente da clínica o menu não repete (lead segue para o FAQ)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r" });
  const res = await route({ from: FROM, body: "Oi" });
  assert.equal(res.intent, "faq");
  assert.equal(invokedNames().includes("sendMainMenu"), false);
});

test("1.5: botões do site (lista de espera, mapeamento, menor de 4) têm resposta fixa sem IA quando o menu não cabe", async () => {
  const cases: Array<[string, string, keyof typeof SITE_PREFILL_REPLIES]> = [
    ["Olá! Quero entrar na lista de espera da clínica FaçaAmigos", "site_lista_espera", "lista_espera"],
    ["Acabei de fazer o Mapeamento Comportamental do Arthur. Gostaria de conversar.", "site_mapeamento", "mapeamento"],
    ["Oi! Minha criança (Arthur) tem menos de 4 anos e eu gostaria de conversar sobre o desenvolvimento dela.", "site_menor_4", "menor_4"],
  ];
  for (const [body, intent, key] of cases) {
    resetHarness();
    arrange({ conversation: { id: "c1" }, recentOutbound: true });
    const res = await route({ from: FROM, body });
    assert.deepEqual(res, { intent, replyMessage: SITE_PREFILL_REPLIES[key] }, intent);
    assert.equal(invokedNames().includes("processFaqBotStep"), false);
  }
});

test("1.5: texto 'info' do site com resposta recente não tem resposta fixa e vai ao FAQ", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r" });
  const res = await route({ from: FROM, body: "Olá! Gostaria de informações sobre o FaçaAmigos" });
  assert.equal(res.intent, "faq");
});

test("1.5: falha ao enviar o menu só loga e o FAQ responde", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.impl.sendMainMenu = async () => {
    throw new Error("template down");
  };
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq", replyMessage: "r" });
  const res = await route({ from: FROM, body: "preço?" });
  assert.ok(logged("Initial Greeting Error"));
  assert.equal(res.intent, "faq");
});

test("PINADO: anexo não tratado por ninguém de um contato novo recebe o MENU (a saudação não olha se há mídia)", async () => {
  arrange({ conversation: { id: "c1" } });
  const res = await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url });
  assert.equal(res.intent, "menu_inicial");
});

// ---------------------------------------------------------------- 2 FAQ

test("2: FAQ tratou: devolve intent, resposta e concluded, recebendo todo o contexto da conversa", async () => {
  arrange({
    conversation: { id: "c1", kind: "patient", patient_id: "p1" },
    guardian: { id: "g1", patient_id: "p1", phone: "11987654321" },
    recentOutbound: true,
  });
  harness.impl.processFaqBotStep = async () => ({ handled: true, intent: "faq_convenio", replyMessage: "Atendemos Unimed", concluded: true });
  const res = await route({ from: FROM, body: "vocês atendem unimed?" });
  assert.deepEqual(res, { intent: "faq_convenio", replyMessage: "Atendemos Unimed", concluded: true });
  assert.deepEqual(argsOf("processFaqBotStep"), [
    [{ phone: PHONE, body: "vocês atendem unimed?", conversationId: "c1", patientId: "p1", guardianId: "g1", conversationKind: "patient" }],
  ]);
});

test("2: contato sem cadastro passa patientId/guardianId null e kind lead", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "dúvida" });
  assert.deepEqual(argsOf("processFaqBotStep"), [[{ phone: PHONE, body: "dúvida", conversationId: "c1", patientId: null, guardianId: null, conversationKind: "lead" }]]);
});

// ---------------------------------------------------------------- 3 fallback

test("3: FAQ não tratou e há greetingFallback configurado: devolve o texto configurado", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: true, greetingFallback: "Texto da clínica" });
  const res = await route({ from: FROM, body: "algo" });
  assert.deepEqual(res, { intent: "atendimento_geral", replyMessage: "Texto da clínica" });
});

test("3: FAQ falha (exceção) cai no mesmo fallback; o usuário vê o fallback, não o erro", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.processFaqBotStep = async () => {
    throw new Error("gemini 503");
  };
  harness.impl.getChatbotSettings = async () => ({ botEnabled: true, greetingFallback: "Texto da clínica" });
  const res = await route({ from: FROM, body: "algo" });
  assert.ok(logged("FAQ Bot Error"));
  assert.equal(res.replyMessage, "Texto da clínica");
});

test("3: sem greetingFallback e com resposta recente da clínica: resposta curta (sem repetir boas-vindas)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  const res = await route({ from: FROM, body: "algo" });
  assert.deepEqual(res, { intent: "atendimento_geral", replyMessage: FALLBACK_SHORT });
});

test("3: greetingFallback tem prioridade sobre a resposta curta", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  harness.impl.getChatbotSettings = async () => ({ botEnabled: true, greetingFallback: "Config" });
  const res = await route({ from: FROM, body: "algo" });
  assert.equal(res.replyMessage, "Config");
});

test("3: texto padrão final traz o nome da clínica e o MENU (paciente sem resposta recente, texto livre)", async () => {
  arrange({ conversation: { id: "c1", kind: "patient", patient_id: "p1" }, guardian: { id: "g1", patient_id: "p1", phone: "11987654321" } });
  const res = await route({ from: FROM, body: "preciso de ajuda com a guia" });
  assert.deepEqual(res, {
    intent: "atendimento_geral",
    replyMessage:
      `Olá! 💙 Boas-vindas ao *${CLINIC_NAME}*! 🧩\n\n` +
      "• Para ver as opções, responda *MENU*.\n\n" +
      "Ou escreva sua dúvida por aqui! ✨",
  });
});

test("3: falha ao ler settings no fallback só loga; ainda responde o texto padrão/curto", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  let n = 0;
  harness.impl.getChatbotSettings = async () => {
    // 1ª chamada: gate geral; 2ª: fallback
    if (++n === 2) throw new Error("settings down");
    return { botEnabled: true, greetingFallback: "" };
  };
  const res = await route({ from: FROM, body: "algo" });
  assert.ok(logged("Greeting Fallback Settings Error"));
  assert.equal(res.replyMessage, FALLBACK_SHORT);
});

test("3: falha na consulta de resposta recente (messages) é engolida em todos os passos e cai no texto padrão", async () => {
  arrange({ conversation: { id: "c1" } });
  harness.db.failOn("messages", "select");
  const res = await route({ from: FROM, body: "algo" });
  assert.ok(logged("Initial Greeting Error"));
  assert.ok(logged("Fallback Recent Outbound Error"));
  assert.equal(res.intent, "atendimento_geral");
  assert.ok(res.replyMessage.includes("responda *MENU*"));
  assert.notEqual(res.replyMessage, FALLBACK_SHORT);
});

test("INITIAL_GREETING_REPLY continua exportado (consumido por outros módulos)", () => {
  assert.ok(INITIAL_GREETING_REPLY.includes("AGENDAR"));
});

// ---------------------------------------------------------------- ordem completa

test("ordem dos passos, texto livre sem anexo, nada trata: intake, oferta, retomada, gate, menu, pré-anamnese, anamnese, FAQ, fallback", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "algo" });
  assert.deepEqual(invokedNames(), [
    "processIntakeBotStep",
    "processEvaluationOfferStep",
    "handleResumeReply",
    "getChatbotSettings",
    "processWelcomeMenuStep",
    "processPreAnamnesisStep",
    "processAnamnesisChatbotStep",
    "processFaqBotStep",
    "getChatbotSettings",
  ]);
});

test("ordem com sessão de faltas ativa: o bot de faltas fica entre o menu e a pré-anamnese", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true, session: { current_step: "absence_x", collected_data: {} } });
  await route({ from: FROM, body: "algo" });
  assert.deepEqual(invokedNames().slice(3, 7), ["getChatbotSettings", "processWelcomeMenuStep", "processAbsenceBotStep", "processPreAnamnesisStep"]);
});

test("ordem com anexo (foto): intake, oferta, mídia a frio, gate; sem retomada, sem menu, sem pedido de humano", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "", media: IMG, mediaUrl0: IMG[0].url, mediaContentType0: "image/jpeg" });
  assert.deepEqual(invokedNames(), [
    "processIntakeBotStep",
    "processEvaluationOfferStep",
    "handleColdWhatsappMedia",
    "getChatbotSettings",
    "processPreAnamnesisStep",
    "processAnamnesisChatbotStep",
    "processFaqBotStep",
    "getChatbotSettings",
  ]);
});

test("ordem na conversa assumida por humano: só os passos 0.6, 0.65, 0.75 e o gate rodam", async () => {
  arrange({ conversation: { id: "c1", is_bot_active: false } });
  await route({ from: FROM, body: "algo" });
  assert.deepEqual(invokedNames(), [
    "processIntakeBotStep",
    "processEvaluationOfferStep",
    "handleResumeReply",
    "notifyStaffOfConversation",
    "getChatbotSettings",
    "answerFixedFactWhileHumanHandling",
  ]);
});

test("a mensagem de entrada é a única gravação em messages feita pelo roteador (a resposta é logada por quem chama)", async () => {
  arrange({ conversation: { id: "c1" }, recentOutbound: true });
  await route({ from: FROM, body: "algo" });
  assert.equal(harness.db.callsFor("messages", "insert").length, 1);
  assert.equal(harness.db.callsFor("chatbot_sessions", "update").length, 0);
  assert.equal(harness.db.callsFor("chatbot_sessions", "insert").length, 0);
});
