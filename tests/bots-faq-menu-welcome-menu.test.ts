// Teste de caracterização de lib/welcome-menu.ts: roteamento das opções do menu
// do WhatsApp, envio rico com texto de reserva, registro das mensagens do bot e
// handoff para a equipe. Trava o comportamento de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, withConsoleCapture, type FakeDb } from "./helpers/bots-faq-menu-fake-db.ts";

const PHONE = "+5591988887777";
const FROM = "whatsapp:+5591988887777";
const CONV = "conv-1";
const SUFFIX = "[FORA-DO-HORARIO]";

type SendArgs = { to: string; message: string; mediaUrl?: string[]; contentSid?: string; contentVariables?: Record<string, string> };
type Settings = {
  particularPricesImageUrl: string | null;
  menuContentSids: { welcomeMenu: string | null; particularMenu: string | null; navBack: string | null; particularActions: string | null };
};

const state = {
  db: createFakeDb() as FakeDb,
  sends: [] as SendArgs[],
  sendResult: (_a: SendArgs): { success: boolean; messageId?: string; error?: string; errorCode?: number } => ({ success: true, messageId: "SM1" }),
  settings: null as unknown as Settings,
  catalog: [] as Array<{ name: string; sessions: number; price: number }>,
  insurers: [] as Array<{ id: string; name: string }>,
  anamnesisStarted: [] as string[],
  escalations: [] as Array<{ id: string; reason: string }>,
  closed: [] as string[],
  inHours: true,
};

function resetState() {
  state.db = createFakeDb();
  state.sends = [];
  state.sendResult = () => ({ success: true, messageId: "SM1" });
  state.settings = {
    particularPricesImageUrl: null,
    menuContentSids: { welcomeMenu: null, particularMenu: null, navBack: null, particularActions: null },
  };
  state.catalog = [];
  state.insurers = [];
  state.anamnesisStarted = [];
  state.escalations = [];
  state.closed = [];
  state.inHours = true;
  delete process.env.TWILIO_WELCOME_MENU_CONTENT_SID;
  delete process.env.TWILIO_PARTICULAR_MENU_CONTENT_SID;
  delete process.env.TWILIO_NAV_BACK_CONTENT_SID;
  delete process.env.TWILIO_PARTICULAR_ACTIONS_CONTENT_SID;
}

mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => state.db.client } });
mock.module("@/lib/whatsapp", {
  namedExports: {
    sendWhatsApp: async (a: SendArgs) => {
      state.sends.push(a);
      return state.sendResult(a);
    },
    isWhatsAppWindowClosedError: (code: number | undefined) => code === 63016,
  },
});
mock.module("@/lib/particular-plans", { namedExports: { loadParticularPlanCatalog: async () => state.catalog } });
mock.module("@/lib/twilio-anamnesis-bot", {
  namedExports: {
    loadActiveInsurers: async () => state.insurers,
    startAnamnesisFlow: async (phone: string) => void state.anamnesisStarted.push(phone),
  },
});
mock.module("@/lib/twilio-faq-bot", {
  namedExports: {
    getChatbotSettings: async () => state.settings,
    escalateConversation: async (id: string, reason: string) => void state.escalations.push({ id, reason }),
    isWithinBusinessHoursNow: async () => state.inHours,
    closeConversationAfterFinalReply: async (id: string) => void state.closed.push(id),
    OUT_OF_HOURS_ESCALATION_SUFFIX: SUFFIX,
  },
});

const wm = await import("@/lib/welcome-menu");
const pure = await import("@/lib/welcome-menu-pure");

beforeEach(resetState);
after(() => mock.reset());

/** Programa o estado da conversa: step da sessão e intent da última mensagem do bot. */
function setConversation(opts: { step?: string | null; lastIntent?: string | null }) {
  state.db.when("chatbot_sessions", "select", { data: opts.step === null ? null : { current_step: opts.step ?? "idle" } });
  state.db.when("messages", "select", { data: opts.lastIntent ? [{ intent: opts.lastIntent }] : [] });
}

const step = (body: string, extra: { listId?: string; buttonPayload?: string; conversationId?: string | null } = {}) =>
  wm.processWelcomeMenuStep({ from: FROM, body, listId: extra.listId, buttonPayload: extra.buttonPayload, conversationId: extra.conversationId === undefined ? CONV : extra.conversationId });

test("sem conversa registrada: não trata e nem consulta o banco", async () => {
  const r = await step("1", { conversationId: null });
  assert.deepEqual(r, { handled: false, replyMessage: "", intent: "" });
  assert.equal(state.db.calls.length, 0);
});

test("sessão no meio de outro fluxo (qualquer step diferente de vazio/idle/completed): não trata", async () => {
  for (const s of ["intake_nome", "awaiting_attachment", "oferta_avaliacao"]) {
    resetState();
    setConversation({ step: s, lastIntent: pure.MENU_INTENT });
    const r = await step("menu");
    assert.equal(r.handled, false, s);
    // nem chega a ler a última mensagem do bot
    assert.equal(state.db.of("messages").length, 0, s);
  }
});

test("sessão idle, completed, vazia ou inexistente deixa o menu atuar", async () => {
  for (const s of ["idle", "completed", "", null]) {
    resetState();
    setConversation({ step: s });
    const r = await step("menu");
    assert.equal(r.handled, true, String(s));
    assert.equal(r.intent, "menu_inicial", String(s));
  }
});

test("a sessão é buscada pelo telefone E.164 e a última mensagem do bot por conversa/saída/bot, mais recente primeiro", async () => {
  setConversation({ step: "idle" });
  await step("menu");
  const session = state.db.of("chatbot_sessions", "select")[0];
  assert.equal(state.db.filterValue(session, "eq", "phone_number"), PHONE);
  const last = state.db.of("messages", "select")[0];
  assert.equal(state.db.filterValue(last, "eq", "conversation_id"), CONV);
  assert.equal(state.db.filterValue(last, "eq", "direction"), "outbound");
  assert.equal(state.db.filterValue(last, "eq", "sender_type"), "bot");
  assert.deepEqual(state.db.filterValue(last, "order", "sent_at"), { ascending: false });
  assert.equal(state.db.filterValue(last, "limit", ""), 1);
});

test("MENU sem Content configurado: devolve o texto numerado ao webhook, sem enviar nada", async () => {
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_VALORES_INTENT });
  const r = await step("menu principal");
  assert.deepEqual(r, { handled: true, replyMessage: pure.WELCOME_MENU_TEXT, intent: pure.MENU_INTENT });
  assert.equal(state.sends.length, 0);
});

test("MENU com Content configurado: envia a lista, registra como mensagem do bot e devolve resposta vazia", async () => {
  state.settings.menuContentSids.welcomeMenu = "HXmain";
  state.db.when("twilio_conversations", "select", { data: { patient_id: "p1", guardian_id: "g1" } });
  setConversation({ step: "idle" });
  const r = await step("menu");
  assert.deepEqual(r, { handled: true, replyMessage: "", intent: pure.MENU_INTENT });
  assert.equal(state.sends.length, 1);
  assert.equal(state.sends[0].to, PHONE);
  assert.equal(state.sends[0].contentSid, "HXmain");
  assert.equal(state.sends[0].message, pure.WELCOME_MENU_TEXT);

  const inserted = state.db.of("messages", "insert");
  assert.equal(inserted.length, 1);
  const row = inserted[0].payload as Record<string, unknown>;
  assert.equal(row.patient_id, "p1");
  assert.equal(row.guardian_id, "g1");
  assert.equal(row.conversation_id, CONV);
  assert.equal(row.sender_type, "bot");
  assert.equal(row.direction, "outbound");
  assert.equal(row.channel, "whatsapp");
  assert.equal(row.intent, pure.MENU_INTENT);
  assert.equal(row.delivery_status, "sent");
  assert.equal(row.twilio_sid, "SM1");
  assert.equal(row.media_url, null);

  const upd = state.db.of("twilio_conversations", "update");
  assert.equal(upd.length, 1);
  assert.equal(state.db.filterValue(upd[0], "eq", "id"), CONV);
  assert.ok(String((upd[0].payload as { last_message_preview: string }).last_message_preview).length > 0);
});

test("o SID do banco vence a variável de ambiente; sem o do banco usa a variável", async () => {
  process.env.TWILIO_WELCOME_MENU_CONTENT_SID = "HXenv";
  setConversation({ step: "idle" });
  await step("menu");
  assert.equal(state.sends[0].contentSid, "HXenv");

  resetState();
  process.env.TWILIO_WELCOME_MENU_CONTENT_SID = "HXenv";
  state.settings.menuContentSids.welcomeMenu = "HXdb";
  setConversation({ step: "idle" });
  await step("menu");
  assert.equal(state.sends[0].contentSid, "HXdb");
});

test("envio rico falha: cai no texto de reserva, loga e não grava mensagem", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.settings.menuContentSids.welcomeMenu = "HXmain";
    state.sendResult = () => ({ success: false, error: "boom" });
    setConversation({ step: "idle" });
    const r = await step("menu");
    assert.deepEqual(r, { handled: true, replyMessage: pure.WELCOME_MENU_TEXT, intent: pure.MENU_INTENT });
    assert.equal(state.db.of("messages", "insert").length, 0);
    assert.equal(errors.length, 1);
  });
});

test("falha ao registrar a mensagem enviada é engolida: usuário não vê erro, nada mais é gravado", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.settings.menuContentSids.welcomeMenu = "HXmain";
    setConversation({ step: "idle" });
    state.db.when("twilio_conversations", "select", () => {
      throw new Error("db fora");
    });
    const r = await step("menu");
    assert.deepEqual(r, { handled: true, replyMessage: "", intent: pure.MENU_INTENT });
    assert.equal(errors.length, 1);
    assert.equal(state.db.of("messages", "insert").length, 0);
  });
});

test("VOLTAR: volta ao submenu Particular quando a última tela foi Como funciona, Valores ou coleta; senão ao menu principal", async () => {
  for (const [last, expected] of [
    [pure.PARTICULAR_COMO_FUNCIONA_INTENT, pure.PARTICULAR_MENU_INTENT],
    [pure.PARTICULAR_VALORES_INTENT, pure.PARTICULAR_MENU_INTENT],
    [pure.PARTICULAR_COLETA_INTENT, pure.PARTICULAR_MENU_INTENT],
    ["menu_terapias", pure.MENU_INTENT],
    [pure.PARTICULAR_MENU_INTENT, pure.MENU_INTENT],
    [null, pure.MENU_INTENT],
  ] as const) {
    resetState();
    setConversation({ step: "idle", lastIntent: last });
    const r = await step("voltar");
    assert.equal(r.intent, expected, String(last));
    assert.equal(r.handled, true);
  }
});

test("VOLTAR vale mesmo digitando '0' ou tocando em nav_back, e vence o texto da tela atual", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  assert.equal((await step("0")).intent, pure.MENU_INTENT);
  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_VALORES_INTENT });
  assert.equal((await step("", { buttonPayload: "nav_back" })).intent, pure.PARTICULAR_MENU_INTENT);
});

test("submenu Particular com Content: usa o SID próprio da tela", async () => {
  state.settings.menuContentSids.particularMenu = "HXpart";
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_COMO_FUNCIONA_INTENT });
  const r = await step("voltar");
  assert.equal(state.sends[0].contentSid, "HXpart");
  assert.equal(state.sends[0].message, pure.PARTICULAR_MENU_TEXT);
  assert.equal(r.intent, pure.PARTICULAR_MENU_INTENT);
  assert.equal(r.replyMessage, "");
});

test("toque numa opção da lista vale mesmo com lista antiga (última tela qualquer)", async () => {
  setConversation({ step: "idle", lastIntent: "menu_terapias" });
  const r = await step("Atendimento particular", { listId: "menu_particular" });
  assert.equal(r.intent, pure.PARTICULAR_MENU_INTENT);
  assert.equal(r.handled, true);
});

test("toque numa opção do submenu Particular vale mesmo com a última tela sendo outra", async () => {
  setConversation({ step: "idle", lastIntent: "menu_terapias" });
  const r = await step("Agendar avaliação", { listId: "part_agendar" });
  assert.deepEqual(r, { handled: true, replyMessage: pure.PARTICULAR_AGENDAR_COLETA, intent: pure.PARTICULAR_COLETA_INTENT });
});

test("toque em id desconhecido com prefixo menu_/part_ não é tratado", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  assert.equal((await step("x", { listId: "menu_inexistente" })).handled, false);
  resetState();
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  assert.equal((await step("x", { buttonPayload: "part_inexistente" })).handled, false);
});

test("menu principal digitado: número leva à opção; texto livre não é tratado", async () => {
  state.insurers = [{ id: "i1", name: "Unimed" }, { id: "i2", name: "PROASA" }];
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("2");
  assert.equal(r.intent, "menu_plano");
  assert.deepEqual(state.anamnesisStarted, [PHONE]);
  assert.match(r.replyMessage, /\*Unimed\*, \*PROASA\*/);

  resetState();
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  assert.deepEqual(await step("oi, quero saber o preço"), { handled: false, replyMessage: "", intent: "" });
  assert.equal(state.anamnesisStarted.length, 0);
});

test("título digitado da opção também escolhe", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("Plano de saúde");
  assert.equal(r.intent, "menu_plano");
});

test("menu_plano sem convênios cadastrados usa o texto genérico e ainda inicia a anamnese", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("", { listId: "menu_plano" });
  assert.match(r.replyMessage, /nossos convênios parceiros/);
  assert.deepEqual(state.anamnesisStarted, [PHONE]);
  assert.equal(r.handled, true);
});

test("Terapias: texto com as terapias e botão Voltar quando o SID existe; senão texto puro", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const plain = await step("3");
  assert.equal(plain.intent, "menu_terapias");
  assert.equal(plain.replyMessage, pure.buildTherapiesMessage());

  resetState();
  state.settings.menuContentSids.navBack = "HXback";
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const rich = await step("3");
  assert.equal(rich.replyMessage, "");
  assert.equal(state.sends[0].contentSid, "HXback");
  assert.deepEqual(state.sends[0].contentVariables, { "1": pure.buildTherapiesMessage() });
});

test("Dúvidas: manda o convite para escrever, sem escalar", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("5");
  assert.deepEqual(r, { handled: true, replyMessage: pure.DUVIDAS_PROMPT, intent: "menu_duvidas" });
  assert.equal(state.escalations.length, 0);
});

test("Conhecer a clínica: lê endereço e horário no banco e monta a mensagem", async () => {
  state.db.when("clinics", "select", {
    data: {
      name: "FaçaAmigos",
      endereco_logradouro: "Av. Teste",
      endereco_numero: "100",
      endereco_cidade: "Belém",
      endereco_uf: "PA",
    },
  });
  state.db.when("clinic_business_hours", "select", { data: [{ day_of_week: 1, open_time: "08:00:00", close_time: "17:00:00" }] });
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("4");
  assert.equal(r.intent, "menu_conhecer");
  assert.match(r.replyMessage, /📍 Av\. Teste, 100/);
  assert.match(r.replyMessage, /Como chegar: https:\/\/share\.google/);
  assert.match(r.replyMessage, /🕐 segunda, das 08h às 17h/);
  assert.match(r.replyMessage, /ATENDENTE/);
  const hours = state.db.of("clinic_business_hours", "select")[0];
  assert.ok(hours.filters.some((f) => f.method === "eq" && f.column === "clinic_id"));
});

test("Conhecer a clínica sem endereço nem horário cadastrados: só o convite e o link do mapa", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("4");
  assert.doesNotMatch(r.replyMessage, /📍/);
  assert.doesNotMatch(r.replyMessage, /🕐/);
  assert.match(r.replyMessage, /Como chegar/);
});

test("Currículos: encerra a conversa e responde com a mensagem do site mais o rodapé de voltar", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const r = await step("6");
  assert.deepEqual(state.closed, [CONV]);
  assert.equal(r.intent, "menu_curriculo");
  assert.equal(r.replyMessage, `${pure.CURRICULO_REPLY}\n\n${pure.BACK_TO_MENU_FOOTER}`);
  assert.equal(state.escalations.length, 0);
});

test("Outros assuntos: escala como pediu_humano; fora do horário acrescenta o aviso", async () => {
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const inHours = await step("7");
  assert.deepEqual(state.escalations, [{ id: CONV, reason: "pediu_humano" }]);
  assert.equal(inHours.replyMessage, pure.HUMANO_HANDOFF);
  assert.equal(inHours.intent, "menu_outros");

  resetState();
  state.inHours = false;
  setConversation({ step: "idle", lastIntent: pure.MENU_INTENT });
  const out = await step("7");
  assert.equal(out.replyMessage, pure.HUMANO_HANDOFF + SUFFIX);
});

test("Submenu Particular digitado: 1 Como funciona, 2 Valores, 3 Agendar, 4 atendente, 5 voltar ao menu", async () => {
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const como = await step("1");
  assert.equal(como.intent, pure.PARTICULAR_COMO_FUNCIONA_INTENT);
  assert.equal(como.replyMessage, pure.PARTICULAR_COMO_FUNCIONA);

  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const agendar = await step("3");
  assert.deepEqual(agendar, { handled: true, replyMessage: pure.PARTICULAR_AGENDAR_COLETA, intent: pure.PARTICULAR_COLETA_INTENT });

  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const humano = await step("4");
  assert.equal(humano.intent, "part_humano");
  assert.deepEqual(state.escalations, [{ id: CONV, reason: "particular" }]);

  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const back = await step("5");
  assert.equal(back.intent, pure.MENU_INTENT);

  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  assert.equal((await step("abacaxi")).handled, false);
});

test("Como funciona com Content: envia pelo SID das ações com o texto como variável", async () => {
  state.settings.menuContentSids.particularActions = "HXact";
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const r = await step("1");
  assert.equal(r.replyMessage, "");
  assert.equal(state.sends[0].contentSid, "HXact");
  assert.deepEqual(state.sends[0].contentVariables, { "1": pure.PARTICULAR_COMO_FUNCIONA });
});

test("Valores: envia a arte padrão do app com a legenda e registra o intent part_valores com a mídia", async () => {
  state.db.when("twilio_conversations", "select", { data: { patient_id: null, guardian_id: null } });
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  const r = await step("2");
  assert.equal(r.intent, pure.PARTICULAR_VALORES_INTENT);
  assert.equal(r.replyMessage, "");
  assert.equal(state.sends.length, 1);
  assert.match(state.sends[0].mediaUrl?.[0] ?? "", /\/chatbot\/planos-particular\.jpg$/);
  assert.equal(state.sends[0].message, pure.buildParticularPricesCaption());
  const row = state.db.of("messages", "insert")[0].payload as Record<string, unknown>;
  assert.equal(row.media_url, state.sends[0].mediaUrl?.[0]);
  assert.equal(row.intent, pure.PARTICULAR_VALORES_INTENT);
});

test("Valores: a URL da arte configurada pelo gestor vence a padrão", async () => {
  state.settings.particularPricesImageUrl = "https://cdn.exemplo/arte.png";
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  await step("2");
  assert.deepEqual(state.sends[0].mediaUrl, ["https://cdn.exemplo/arte.png"]);
});

test("Valores: usa o catálogo do banco quando existe; sem catálogo, os planos fixos em código", async () => {
  state.catalog = [{ name: "Plano X", sessions: 2, price: 500 }];
  state.sendResult = () => ({ success: false, error: "imagem" });
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
  await withConsoleCapture(async () => {
    const withCatalog = await step("2");
    assert.equal(withCatalog.replyMessage, pure.buildParticularPricesText([{ name: "Plano X", sessions: 2, price: 500 }]));
    assert.match(withCatalog.replyMessage, /Plano X/);
    assert.doesNotMatch(withCatalog.replyMessage, /Primeiro Passo/);

    resetState();
    state.sendResult = () => ({ success: false, error: "imagem" });
    setConversation({ step: "idle", lastIntent: pure.PARTICULAR_MENU_INTENT });
    const fallback = await step("2");
    // PINADO: sem catálogo no banco, o texto de reserva usa os preços particulares fixos no código (R$ 312,50, 1.190, 2.300...).
    assert.equal(fallback.replyMessage, pure.buildParticularPricesText(pure.PARTICULAR_PLANS));
    assert.match(fallback.replyMessage, /R\$ 1\.190/);
    assert.match(fallback.replyMessage, /R\$ 2\.500/);
  });
});

test("Como funciona / Valores: 1 agenda a avaliação, 2 volta ao submenu, outro texto não é tratado", async () => {
  for (const last of [pure.PARTICULAR_COMO_FUNCIONA_INTENT, pure.PARTICULAR_VALORES_INTENT]) {
    resetState();
    setConversation({ step: "idle", lastIntent: last });
    const a = await step("1");
    assert.equal(a.intent, pure.PARTICULAR_COLETA_INTENT);

    resetState();
    setConversation({ step: "idle", lastIntent: last });
    const b = await step("2");
    assert.equal(b.intent, pure.PARTICULAR_MENU_INTENT);

    resetState();
    setConversation({ step: "idle", lastIntent: last });
    assert.equal((await step("talvez")).handled, false);
  }
});

test("Coleta de dados da avaliação: a próxima mensagem escala 'particular_agendar' e agradece; fora do horário avisa", async () => {
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_COLETA_INTENT });
  const r = await step("Maria, 5 anos, de manhã");
  assert.deepEqual(state.escalations, [{ id: CONV, reason: "particular_agendar" }]);
  assert.equal(r.intent, "particular_agendar");
  assert.equal(r.replyMessage, `${pure.PARTICULAR_AGENDAR_OBRIGADO} em horário comercial. 🤝`);

  resetState();
  state.inHours = false;
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_COLETA_INTENT });
  const out = await step("Maria, 5 anos");
  assert.equal(out.replyMessage.endsWith(SUFFIX), true);
});

test("Coleta: mensagem sem texto útil (só emoji) não escala; texto na coleta que parece 'voltar' volta ao submenu", async () => {
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_COLETA_INTENT });
  const r = await step("👍");
  assert.equal(r.handled, false);
  assert.equal(state.escalations.length, 0);

  resetState();
  setConversation({ step: "idle", lastIntent: pure.PARTICULAR_COLETA_INTENT });
  const back = await step("voltar");
  assert.equal(back.intent, pure.PARTICULAR_MENU_INTENT);
  assert.equal(state.escalations.length, 0);
});

test("última tela desconhecida com texto livre: não trata", async () => {
  setConversation({ step: "idle", lastIntent: "faq_planos" });
  assert.equal((await step("1")).handled, false);
});

test("sendMainMenuNow sem SID: manda o texto, registra como bot com sent_by e atualiza a conversa", async () => {
  state.db.when("twilio_conversations", "select", { data: { patient_id: "p9", guardian_id: "g9" } });
  const r = await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV, sentBy: "user-7" });
  assert.deepEqual(r, { success: true });
  assert.equal(state.sends.length, 1);
  assert.equal(state.sends[0].contentSid, undefined);
  const row = state.db.of("messages", "insert")[0].payload as Record<string, unknown>;
  assert.equal(row.sender_type, "bot");
  assert.equal(row.sent_by, "user-7");
  assert.equal(row.intent, pure.MENU_INTENT);
  assert.equal(row.patient_id, "p9");
  const upd = state.db.of("twilio_conversations", "update")[0].payload as Record<string, unknown>;
  assert.ok(upd.last_message_at);
  assert.ok(upd.last_message_preview);
});

test("sendMainMenuNow sem sentBy grava sent_by nulo", async () => {
  await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV });
  assert.equal((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).sent_by, null);
});

test("sendMainMenuNow: lista falha por motivo comum, tenta de novo como texto numerado", async () => {
  state.settings.menuContentSids.welcomeMenu = "HXmain";
  let n = 0;
  state.sendResult = () => (++n === 1 ? { success: false, error: "lista", errorCode: 1 } : { success: true, messageId: "SM2" });
  const r = await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV });
  assert.deepEqual(r, { success: true });
  assert.equal(state.sends.length, 2);
  assert.equal(state.sends[0].contentSid, "HXmain");
  assert.equal(state.sends[1].contentSid, undefined);
  assert.equal((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).twilio_sid, "SM2");
});

test("sendMainMenuNow: janela de 24h fechada interrompe sem tentar o texto e devolve o erro", async () => {
  state.settings.menuContentSids.welcomeMenu = "HXmain";
  state.sendResult = () => ({ success: false, error: "janela fechada", errorCode: 63016 });
  const r = await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV });
  assert.deepEqual(r, { success: false, error: "janela fechada", errorCode: 63016 });
  assert.equal(state.sends.length, 1);
  assert.equal(state.db.of("messages", "insert").length, 0);
});

test("sendMainMenuNow: as duas tentativas falham, devolve o último erro; sem mensagem usa o texto padrão", async () => {
  state.settings.menuContentSids.welcomeMenu = "HXmain";
  state.sendResult = () => ({ success: false });
  const r = await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV });
  assert.deepEqual(r, { success: false, error: "Falha ao enviar o menu.", errorCode: undefined });
  assert.equal(state.sends.length, 2);
});

test("sendMainMenuNow: falha ao registrar não derruba, ainda é sucesso", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.db.when("twilio_conversations", "select", () => {
      throw new Error("db fora");
    });
    const r = await wm.sendMainMenuNow({ phone: PHONE, conversationId: CONV });
    assert.deepEqual(r, { success: true });
    assert.equal(errors.length, 1);
  });
});

test("DEFAULT_PARTICULAR_PRICES_IMAGE_PATH", () => {
  assert.equal(wm.DEFAULT_PARTICULAR_PRICES_IMAGE_PATH, "/chatbot/planos-particular.jpg");
});
