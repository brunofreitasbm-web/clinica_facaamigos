// Teste de caracterização de lib/twilio-faq-bot.ts: ordem das camadas (emprego,
// regras sem IA, cota, IA), montagem do conhecimento (inclusive preços
// particulares), escalonamento, pedido de relatório e caches. Trava o
// comportamento de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, withConsoleCapture, type FakeDb, type DbCall } from "./helpers/bots-faq-menu-fake-db.ts";

const NOW = "2026-11-10T12:00:00.000Z";
const TODAY = "2026-11-10";
const CONV = "conv-1";
const PHONE = "+5591988887777";

type AiOptions = { prompt: string; systemInstruction: string; conversationHistory: Array<{ role: string; content: string }>; temperature: number; jsonMode: boolean; feature: string };

const state = {
  db: createFakeDb() as FakeDb,
  aiConfigured: true,
  aiCalls: [] as AiOptions[],
  aiResult: (): { success: boolean; text?: string } => ({ success: true, text: "{}" }),
  pushed: [] as string[],
  patientContext: "",
  contextCalls: [] as Array<string | null>,
};

mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => state.db.client } });
mock.module("@/lib/chat-llm", {
  namedExports: {
    isChatAiConfigured: () => state.aiConfigured,
    generateChatResponse: async (o: AiOptions) => {
      state.aiCalls.push(o);
      return state.aiResult();
    },
  },
});
mock.module("@/lib/web-push", { namedExports: { notifyStaffOfConversation: async (id: string) => void state.pushed.push(id) } });
mock.module("@/lib/patient-context", {
  namedExports: {
    loadPatientContextBlock: async (id: string | null) => {
      state.contextCalls.push(id);
      return state.patientContext;
    },
  },
});

const bot = await import("@/lib/twilio-faq-bot");
const jobPure = await import("@/lib/job-inquiry-pure");

function reply(obj: Record<string, unknown>) {
  state.aiResult = () => ({ success: true, text: JSON.stringify(obj) });
}

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  state.db = createFakeDb();
  state.aiConfigured = true;
  state.aiCalls = [];
  state.aiResult = () => ({ success: true, text: "{}" });
  state.pushed = [];
  state.patientContext = "";
  state.contextCalls = [];
  delete process.env.FAQ_RULES_DISABLED;
  bot.invalidateKnowledgeCache();
});
after(() => {
  mock.timers.reset();
  mock.reset();
});

const AI_BODY = "Meu filho precisa de ajuda com a fala"; // trava as regras sem IA ("meu"/"filho")
const run = (body: string, extra: Partial<Parameters<typeof bot.processFaqBotStep>[0]> = {}) =>
  bot.processFaqBotStep({ phone: PHONE, body, conversationId: CONV, ...extra });

const updatesOf = (table: string) => state.db.of(table, "update");
const withBusinessHours = (minutes: number) => state.db.whenRpc("business_minutes_between", { data: minutes });

// ---------------------------------------------------------------------------
// Configurações e caches
// ---------------------------------------------------------------------------
test("getChatbotSettings sem linha no banco: padrões (bot ligado, 20 respostas/dia, nenhum SID)", async () => {
  const s = await bot.getChatbotSettings("c1");
  assert.deepEqual(s, {
    botEnabled: true,
    dailyReplyLimit: 20,
    greetingFallback: null,
    agendaStatusNote: null,
    particularPricesImageUrl: null,
    menuContentSids: { welcomeMenu: null, particularMenu: null, navBack: null, particularActions: null },
  });
  const call = state.db.of("chatbot_settings", "select")[0];
  assert.equal(state.db.filterValue(call, "eq", "clinic_id"), "c1");
});

test("getChatbotSettings: aplica trim e transforma texto em branco em null; respeita o que está salvo", async () => {
  state.db.when("chatbot_settings", "select", {
    data: {
      bot_enabled: false,
      daily_reply_limit: 5,
      greeting_fallback: "oi",
      agenda_status_note: "  agenda em montagem  ",
      particular_prices_image_url: "   ",
      welcome_menu_content_sid: " HX1 ",
      particular_menu_content_sid: "",
      nav_back_content_sid: null,
      particular_actions_content_sid: "HX4",
    },
  });
  const s = await bot.getChatbotSettings("c1");
  assert.equal(s.botEnabled, false);
  assert.equal(s.dailyReplyLimit, 5);
  assert.equal(s.greetingFallback, "oi");
  assert.equal(s.agendaStatusNote, "agenda em montagem");
  assert.equal(s.particularPricesImageUrl, null);
  assert.deepEqual(s.menuContentSids, { welcomeMenu: "HX1", particularMenu: null, navBack: null, particularActions: "HX4" });
});

test("getChatbotSettings: cache de 5 minutos por clínica; depois do TTL lê de novo", async () => {
  await bot.getChatbotSettings("c1");
  await bot.getChatbotSettings("c1");
  assert.equal(state.db.of("chatbot_settings", "select").length, 1);
  await bot.getChatbotSettings("c2");
  assert.equal(state.db.of("chatbot_settings", "select").length, 2);
  mock.timers.tick(5 * 60 * 1000 - 1);
  await bot.getChatbotSettings("c1");
  assert.equal(state.db.of("chatbot_settings", "select").length, 2);
  mock.timers.tick(2);
  await bot.getChatbotSettings("c1");
  assert.equal(state.db.of("chatbot_settings", "select").length, 3);
});

test("invalidateKnowledgeCache(clinica) limpa só aquela clínica; sem argumento limpa tudo", async () => {
  await bot.getChatbotSettings("c1");
  await bot.getChatbotSettings("c2");
  bot.invalidateKnowledgeCache("c1");
  await bot.getChatbotSettings("c1");
  await bot.getChatbotSettings("c2");
  assert.equal(state.db.of("chatbot_settings", "select").length, 3);
  bot.invalidateKnowledgeCache();
  await bot.getChatbotSettings("c1");
  await bot.getChatbotSettings("c2");
  assert.equal(state.db.of("chatbot_settings", "select").length, 5);
});

// ---------------------------------------------------------------------------
// Camada de emprego (antes de tudo)
// ---------------------------------------------------------------------------
test("mensagem vazia ou só espaços: não trata e não toca no banco nem na IA", async () => {
  for (const body of ["", "   \n"]) {
    const r = await run(body);
    assert.deepEqual(r, { handled: false, replyMessage: "", intent: "", escalated: false });
  }
  assert.equal(state.db.calls.length, 0);
  assert.equal(state.aiCalls.length, 0);
});

test("currículo explícito: resposta fixa, encerra a conversa, não chama IA nem cota", async () => {
  const r = await run("Quero enviar meu currículo");
  assert.deepEqual(r, { handled: true, replyMessage: jobPure.JOB_INQUIRY_REPLY, intent: "faq_emprego", escalated: false, concluded: true });
  const upd = updatesOf("twilio_conversations");
  assert.equal(upd.length, 1);
  assert.deepEqual(upd[0].payload, { status: "closed" });
  assert.equal(state.db.filterValue(upd[0], "eq", "id"), CONV);
  assert.equal(state.aiCalls.length, 0);
  assert.equal(state.db.of("chatbot_sessions").length, 0);
});

test("currículo sem conversa registrada: responde igual e não grava nada", async () => {
  const r = await run("Quero enviar meu currículo", { conversationId: null });
  assert.equal(r.intent, "faq_emprego");
  assert.equal(state.db.calls.length, 0);
});

test("'vaga' ambígua (horário na agenda) NÃO é tratada como emprego pela camada fixa", async () => {
  state.aiConfigured = false;
  const r = await run("tem vaga para avaliação?");
  assert.notEqual(r.intent, "faq_emprego");
});

// ---------------------------------------------------------------------------
// Camada de regras sem IA
// ---------------------------------------------------------------------------
function seedRules() {
  state.db.when("insurers", "select", { data: [{ id: "i1", name: "Unimed", active: true }, { id: "i2", name: "Particular", active: true }] });
  state.db.when("clinic_faq", "select", {
    data: [{ question: "Onde fica?", answer: "Ficamos no Parque Shopping.", keywords: ["endereço", "onde fica"], category: "local", audience: "ambos" }],
  });
}

test("pergunta simples de convênio é respondida do banco, sem IA, sem cota e sem escalar", async () => {
  seedRules();
  const r = await run("Vocês atendem Unimed?");
  assert.equal(r.handled, true);
  assert.equal(r.intent, "faq_regra_convenio");
  assert.equal(r.escalated, false);
  assert.match(r.replyMessage, /\*Unimed\*/);
  assert.equal(state.aiCalls.length, 0);
  assert.equal(state.db.of("chatbot_sessions").length, 0);
});

test("'Particular' nunca entra na lista de convênios que a regra responde", async () => {
  seedRules();
  const r = await run("Quais planos vocês atendem?");
  assert.equal(r.intent, "faq_regra_lista_convenios");
  assert.match(r.replyMessage, /• Unimed/);
  assert.doesNotMatch(r.replyMessage, /Particular/);
});

test("palavra-chave do clinic_faq responde direto com a resposta do gestor", async () => {
  seedRules();
  const r = await run("Qual o endereço?");
  assert.deepEqual(r, { handled: true, replyMessage: "Ficamos no Parque Shopping.", intent: "faq_regra_faq", escalated: false });
});

test("FAQ_RULES_DISABLED=1 desliga a camada: a mesma pergunta vai para a IA", async () => {
  seedRules();
  process.env.FAQ_RULES_DISABLED = "1";
  reply({ resposta: "Sim!", escalar: false, intent: "planos" });
  const r = await run("Vocês atendem Unimed?");
  assert.equal(r.intent, "faq_planos");
  assert.equal(state.aiCalls.length, 1);
});

test("falha passageira na camada de regras: loga e segue para a IA", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.db.when("clinic_faq", "select", () => {
      throw new Error("db fora");
    }, { once: true });
    reply({ resposta: "Olá!", escalar: false, intent: "outro" });
    const r = await run("Vocês atendem Unimed?");
    assert.equal(r.intent, "faq_outro");
    assert.equal(errors.length, 1);
    assert.equal(state.aiCalls.length, 1);
  });
});

test("falha permanente do banco: a camada de regras engole, mas montar o prompt da IA lança e a exceção chega ao chamador", async () => {
  await withConsoleCapture(async () => {
    state.db.when("clinic_faq", "select", () => {
      throw new Error("db fora");
    });
    // PINADO: processFaqBotStep não tem try/catch em volta do carregamento do conhecimento da IA.
    await assert.rejects(() => run("Vocês atendem Unimed?"), /db fora/);
    assert.equal(state.aiCalls.length, 0);
  });
});

// ---------------------------------------------------------------------------
// IA indisponível, cota e fila
// ---------------------------------------------------------------------------
test("IA não configurada: a pergunta entra na fila (pending/fora_da_base), o bot segue ativo, a família recebe aviso honesto", async () => {
  state.aiConfigured = false;
  const r = await run(AI_BODY);
  assert.equal(r.handled, true);
  assert.equal(r.intent, "ia_indisponivel");
  assert.equal(r.escalated, false);
  assert.match(r.replyMessage, /^Não consegui responder agora\./);
  const upd = updatesOf("twilio_conversations");
  assert.equal(upd.length, 1);
  const payload = upd[0].payload as Record<string, unknown>;
  assert.equal(payload.status, "pending");
  assert.equal(payload.escalation_reason, "fora_da_base");
  assert.ok(payload.escalated_at);
  assert.equal("is_bot_active" in payload, false);
  assert.equal(state.db.filterValue(upd[0], "neq", "status"), "pending");
  assert.deepEqual(state.pushed, [CONV]);
  assert.equal(state.aiCalls.length, 0);
});

test("IA não configurada e sem conversa registrada: não trata", async () => {
  state.aiConfigured = false;
  const r = await run(AI_BODY, { conversationId: null });
  assert.equal(r.handled, false);
  assert.equal(state.db.of("twilio_conversations").length, 0);
});

test("cota diária: grava contador no chatbot_sessions preservando step e dados; usa o teto das configurações", async () => {
  state.db.when("chatbot_sessions", "select", { data: { current_step: "idle", collected_data: { foo: 1, faq_date: TODAY, faq_count: 3 } } });
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const up = state.db.of("chatbot_sessions", "upsert")[0];
  const payload = up.payload as { phone_number: string; current_step: string; collected_data: Record<string, unknown> };
  assert.equal(payload.phone_number, PHONE);
  assert.equal(payload.current_step, "idle");
  assert.deepEqual(payload.collected_data, { foo: 1, faq_date: TODAY, faq_count: 4 });
  assert.deepEqual(up.options, { onConflict: "phone_number" });
});

test("cota: sem sessão prévia começa em 1 com step idle; em outro dia o contador zera", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  let p = state.db.of("chatbot_sessions", "upsert")[0].payload as { current_step: string; collected_data: Record<string, unknown> };
  assert.equal(p.current_step, "idle");
  assert.deepEqual(p.collected_data, { faq_date: TODAY, faq_count: 1 });

  state.db = createFakeDb();
  state.db.when("chatbot_sessions", "select", { data: { current_step: "intake_nome", collected_data: { faq_date: "2026-11-09", faq_count: 99 } } });
  await run(AI_BODY);
  p = state.db.of("chatbot_sessions", "upsert")[0].payload as { current_step: string; collected_data: Record<string, unknown> };
  assert.equal(p.current_step, "intake_nome");
  assert.deepEqual(p.collected_data, { faq_date: TODAY, faq_count: 1 });
});

test("teto diário atingido (padrão 20): aviso 'recebi a sua mensagem', fila pendente, sem IA e sem gravar contador", async () => {
  state.db.when("chatbot_sessions", "select", { data: { current_step: "idle", collected_data: { faq_date: TODAY, faq_count: 20 } } });
  const r = await run(AI_BODY);
  assert.equal(r.intent, "ia_cota_diaria");
  assert.equal(r.handled, true);
  assert.match(r.replyMessage, /^Recebi a sua mensagem\./);
  assert.match(r.replyMessage, /\*MENU\*/);
  assert.equal(state.aiCalls.length, 0);
  assert.equal(state.db.of("chatbot_sessions", "upsert").length, 0);
  assert.equal((updatesOf("twilio_conversations")[0].payload as Record<string, unknown>).status, "pending");
});

test("teto configurado nas configurações vale no lugar do padrão; 19 de 20 ainda responde", async () => {
  state.db.when("chatbot_settings", "select", { data: { daily_reply_limit: 2 } });
  state.db.when("chatbot_sessions", "select", { data: { current_step: "idle", collected_data: { faq_date: TODAY, faq_count: 2 } } });
  const r = await run(AI_BODY);
  assert.equal(r.intent, "ia_cota_diaria");

  state.db = createFakeDb();
  bot.invalidateKnowledgeCache();
  state.db.when("chatbot_sessions", "select", { data: { current_step: "idle", collected_data: { faq_date: TODAY, faq_count: 19 } } });
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  const ok = await run(AI_BODY);
  assert.equal(ok.intent, "faq_outro");
});

// ---------------------------------------------------------------------------
// Prompt: conhecimento, preços particulares e histórico
// ---------------------------------------------------------------------------
function seedKnowledge() {
  state.db.when("clinic_faq", "select", {
    data: [
      { question: "Tem estacionamento?", answer: "Sim, no shopping.", keywords: ["estacionamento", "vaga carro"], category: "local", audience: "ambos" },
      { question: "Telefone?", answer: "⚠️ TODO: preencher telefone", keywords: [], category: null, audience: "ambos" },
      { question: "Quais planos?", answer: "Atendemos *{{convenios}}*; o resto é particular.", keywords: null, category: null, audience: "ambos" },
    ],
  });
  state.db.when("insurers", "select", { data: [{ id: "i1", name: " Unimed " }, { id: "i2", name: "PARTICULAR" }, { id: "i3", name: "PROASA" }] });
  state.db.when("appointment_types", "select", { data: [{ name: "Fonoaudiologia", duration_minutes: 40 }] });
  state.db.when("clinic_business_hours", "select", { data: [{ day_of_week: 1, open_time: "08:00:00", close_time: "17:00:00" }] });
  state.db.when("chatbot_settings", "select", { data: { agenda_status_note: "Agenda em montagem, previsão em dezembro" } });
  state.db.when("insurer_price_tables", "select", {
    data: [
      { procedure_code: "PART-PLANO-LACO", procedure_name: "Plano Laço", price: "1690", valid_from: "2026-01-01", valid_to: null, session_frequency_note: "8 sessões/mês; combináveis" },
      { procedure_code: "PART-PLANO-ENCONTRO", procedure_name: "Plano Encontro", price: 190, valid_from: "2026-01-01", valid_to: null, session_frequency_note: "1 sessão avulsa" },
      { procedure_code: "PART-PLANO-ANTIGO", procedure_name: "Plano Antigo", price: 100, valid_from: "2025-01-01", valid_to: "2026-06-30", session_frequency_note: "2 sessões/mês" },
      { procedure_code: "PART-PLANO-FUTURO", procedure_name: "Plano Futuro", price: 900, valid_from: "2027-01-01", valid_to: null, session_frequency_note: "4 sessões/mês" },
      { procedure_code: "PART-AVAL-NEURO", procedure_name: "Avaliação Neuropsicológica", price: 2500, valid_from: "2026-01-01", valid_to: "2026-11-10", session_frequency_note: null },
      { procedure_code: "PART-FONO", procedure_name: "Fono por sessão", price: 190, valid_from: "2026-01-01", valid_to: null, session_frequency_note: null },
      { procedure_code: "PART-PLANO-SEMNOTA", procedure_name: "Plano Sem Nota", price: 300, valid_from: "2026-01-01", valid_to: null, session_frequency_note: null },
    ],
  });
}

test("o prompt traz FAQ (sem placeholder, com {{convenios}} expandido), convênios sem Particular, tipos, horário e nota de agenda", async () => {
  seedKnowledge();
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  assert.match(sys, /P: Tem estacionamento\? \(também perguntam como: estacionamento, vaga carro\)\nR: Sim, no shopping\./);
  assert.doesNotMatch(sys, /TODO/);
  assert.match(sys, /R: Atendemos \*Unimed e PROASA\*; o resto é particular\./);
  assert.match(sys, /=== CONVÊNIOS ATENDIDOS ===\nUnimed, PROASA\n/);
  assert.match(sys, /=== TIPOS DE ATENDIMENTO E DURAÇÃO ===\nParticular: toda sessão dura 1 hora[^\n]*\nDuração no convênio: Fonoaudiologia \(40 min\)/);
  assert.match(sys, /segunda, das 08h às 17h/);
  assert.match(sys, /Agenda em montagem, previsão em dezembro/);
});

test("preços particulares no prompt: só PART-PLANO-* e a avaliação neuro vigentes, em ordem de preço, com valor por sessão", async () => {
  seedKnowledge();
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  const block = /=== VALORES PARTICULAR \(sem convênio\): PLANOS MENSAIS ===\n(.*)\n/.exec(sys)?.[1] ?? "";
  // PINADO: os preços particulares do prompt vêm do banco (insurer_price_tables), mas a regra 6 do prompt fixa "R$ 312,50" para a sessão avulsa e "3x no cartão" em texto.
  const parts = block.split("; ");
  assert.equal(parts.length, 4);
  // PINADO: plano de 1 sessão sai como "1 sessão(ões)/mês" e plano sem número de sessões na observação sai só com o preço.
  assert.match(parts[0], /^Encontro — 1 sessão\(ões\)\/mês: R\$\s190,00$/);
  assert.match(parts[1], /^Sem Nota: R\$\s300,00$/);
  assert.match(parts[2], /^Laço — 8 sessão\(ões\)\/mês: R\$\s1\.690,00 \(cerca de R\$\s211,25 por sessão\)$/);
  assert.match(parts[3], /^Avaliação Neuropsicológica \(valor fechado, fora dos planos\): R\$\s2\.500,00$/);
  assert.doesNotMatch(block, /Antigo|Futuro|Fono por sessão/);
});

test("a regra 6 do prompt mantém o texto fixo de valores (R$ 312,50 avulsa, 3x sem juros no cartão, bloco de 3 sessões ABA)", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  // PINADO: preço da sessão avulsa e parcelamento fixos no texto do prompt (cópia da fonte oficial insurer_price_tables).
  assert.match(sys, /sem plano é uma sessão avulsa de R\$ 312,50/);
  assert.match(sys, /cartão de crédito em até 3x sem juros/);
  assert.match(sys, /Treino ABA \(3 sessões seguidas\) conta como 3 sessões/);
});

test("regra 16: plano não atendido convida para a conversa de orientação gratuita, sem liminar, valores nem reembolso espontâneos", async () => {
  reply({ resposta: "ok", escalar: false, intent: "planos" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  const rule16 = sys.slice(sys.indexOf("16. PLANO QUE NÃO ATENDEMOS"), sys.indexOf("17. LISTA DE ESPERA"));
  assert.match(rule16, /conversa de orientação gratuita/);
  assert.match(rule16, /responda \*QUERO\*/);
  assert.match(rule16, /"motivo": "pediu_humano"/);
  assert.match(rule16, /NUNCA cite liminar/);
  assert.match(rule16, /NÃO ofereça valores, atendimento particular nem reembolso por iniciativa própria/);
  assert.doesNotMatch(rule16, /emitimos nota fiscal/);
});

test("regra 20: conversa consultiva do particular entra no prompt, depois da 19 e antes do pedido de relatório", async () => {
  reply({ resposta: "ok", escalar: false, intent: "venda_particular" });
  const r = await run(AI_BODY);
  assert.equal(r.intent, "faq_venda_particular");
  const sys = state.aiCalls[0].systemInstruction;
  const i19 = sys.indexOf("19. MAPEAMENTO COMPORTAMENTAL");
  const i20 = sys.indexOf("20. CONVERSA DO ATENDIMENTO PARTICULAR");
  assert.ok(i19 > 0 && i20 > i19 && i20 < sys.indexOf("SOLICITAÇÃO DE RELATÓRIO"));
  assert.match(sys, /"motivo" é null quando escalar for false, senão um de: .*"particular_agendar", "particular_supervisor"/);
  assert.match(sys, /"intent" é um de: .*"venda_particular"/);
});

test("sem dados cadastrados o prompt usa os textos de 'nenhum' que mandam escalar ou não prometer", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  assert.match(sys, /\(nenhuma pergunta cadastrada\)/);
  assert.match(sys, /\(nenhum convênio cadastrado — trate qualquer plano como não atendido, regra 16\)/);
  assert.match(sys, /\(não cadastrado\)/);
  assert.match(sys, /\(nenhum valor particular cadastrado — escale pra equipe humana se perguntarem\)/);
  assert.match(sys, /\(não cadastrado — não prometa horário nenhum\)/);
  assert.match(sys, /\(sem nota — não prometa prazo, vaga nem previsão de agenda\)/);
});

test("público do FAQ: conversa de lead lê 'ambos'+'lead'; de paciente lê 'ambos'+'paciente'; cada tipo tem cache próprio", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  await run(AI_BODY, { conversationKind: "patient" });
  const faqCalls = state.db.of("clinic_faq", "select");
  assert.equal(faqCalls.length, 2);
  assert.deepEqual(state.db.filterValue(faqCalls[0], "in", "audience"), ["ambos", "lead"]);
  assert.deepEqual(state.db.filterValue(faqCalls[1], "in", "audience"), ["ambos", "paciente"]);
  assert.equal(state.db.filterValue(faqCalls[0], "eq", "active"), true);
  await run(AI_BODY);
  assert.equal(state.db.of("clinic_faq", "select").length, 2);
});

test("conhecimento em cache por 5 minutos; invalidar força nova leitura", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  await run(AI_BODY);
  assert.equal(state.db.of("clinic_faq", "select").length, 1);
  mock.timers.tick(5 * 60 * 1000 + 1);
  await run(AI_BODY);
  assert.equal(state.db.of("clinic_faq", "select").length, 2);
  bot.invalidateKnowledgeCache("00000000-0000-0000-0000-000000000000");
  await run(AI_BODY);
  assert.equal(state.db.of("clinic_faq", "select").length, 2);
});

test("a IA recebe o texto, histórico em ordem cronológica (só WhatsApp, até 12), temperatura 0.4, JSON e feature faq_whatsapp", async () => {
  state.db.when("messages", "select", {
    data: [
      { body: "resposta 2", sender_type: "bot", sent_at: "3", intent: "escalado_clinico" },
      { body: "   ", sender_type: "user", sent_at: "2.5" },
      { body: "pergunta 1", sender_type: "user", sent_at: "2" },
      { body: "atendente falou", sender_type: "agent", sent_at: "1" },
    ],
  });
  state.patientContext = "CONTEXTO DO PACIENTE";
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY, { patientId: "p1" });
  const ai = state.aiCalls[0];
  assert.equal(ai.prompt, AI_BODY);
  assert.equal(ai.temperature, 0.4);
  assert.equal(ai.jsonMode, true);
  assert.equal(ai.feature, "faq_whatsapp");
  // Falas da clínica vão no JSON pedido no prompt (em texto corrido, a IA imitava e a resposta era descartada).
  assert.deepEqual(ai.conversationHistory.map((m) => m.role), ["model", "user", "model"]);
  assert.equal(ai.conversationHistory[1].content, "pergunta 1");
  const first = JSON.parse(ai.conversationHistory[0].content);
  assert.deepEqual([first.resposta, first.escalar, first.motivo, first.intent], ["atendente falou", false, null, "outro"]);
  const last = JSON.parse(ai.conversationHistory[2].content);
  assert.deepEqual([last.resposta, last.escalar, last.motivo], ["resposta 2", true, "clinico"]);
  assert.match(ai.systemInstruction, /CONTEXTO DO PACIENTE/);
  assert.deepEqual(state.contextCalls, ["p1"]);
  const h = state.db.of("messages", "select")[0];
  assert.equal(state.db.filterValue(h, "eq", "conversation_id"), CONV);
  assert.equal(state.db.filterValue(h, "eq", "channel"), "whatsapp");
  assert.equal(state.db.filterValue(h, "limit", ""), 12);
  assert.deepEqual(state.db.filterValue(h, "order", "sent_at"), { ascending: false });
});

test("sem conversa registrada: histórico vazio e nenhuma leitura de messages", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY, { conversationId: null });
  assert.deepEqual(state.aiCalls[0].conversationHistory, []);
  assert.equal(state.db.of("messages").length, 0);
  assert.deepEqual(state.contextCalls, [null]);
});

// ---------------------------------------------------------------------------
// Resposta da IA
// ---------------------------------------------------------------------------
test("IA com falha, texto vazio, JSON inválido ou resposta vazia: aviso honesto + fila pendente (fora_da_base)", async () => {
  const cases: Array<() => { success: boolean; text?: string }> = [
    () => ({ success: false }),
    () => ({ success: true, text: "" }),
    () => ({ success: true, text: '{"resposta": "cortada no' }),
    () => ({ success: true, text: JSON.stringify({ resposta: "   ", escalar: false }) }),
    () => ({ success: true, text: JSON.stringify({ escalar: true }) }),
  ];
  for (const make of cases) {
    state.db = createFakeDb();
    state.pushed = [];
    state.aiResult = make;
    await withConsoleCapture(async () => {
      const r = await run(AI_BODY);
      assert.equal(r.intent, "ia_indisponivel");
      assert.equal(r.escalated, false);
      assert.equal(r.handled, true);
    });
    assert.equal((updatesOf("twilio_conversations")[0].payload as Record<string, unknown>).escalation_reason, "fora_da_base");
    assert.deepEqual(state.pushed, [CONV]);
  }
});

test("IA responde em texto corrido (sem JSON): a família recebe a resposta e a conversa entra na fila", async () => {
  await withConsoleCapture(async () => {
    state.aiResult = () => ({ success: true, text: "Atendemos crianças e adolescentes até *17 anos* 💙." });
    const r = await run(AI_BODY);
    assert.equal(r.replyMessage, "Atendemos crianças e adolescentes até *17 anos* 💙.");
    assert.equal(r.intent, "faq_texto_livre");
    assert.equal(r.escalated, false);
  });
  const payload = updatesOf("twilio_conversations")[0].payload as Record<string, unknown>;
  assert.equal(payload.status, "pending");
  assert.equal("is_bot_active" in payload, false);
  assert.deepEqual(state.pushed, [CONV]);
});

test("JSON inválido registra o início da resposta no log", async () => {
  await withConsoleCapture(async ({ errors }) => {
    state.aiResult = () => ({ success: true, text: "x".repeat(500) });
    await run(AI_BODY);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].length < 400);
  });
});

test("falha da IA sem conversa registrada: não trata", async () => {
  state.aiResult = () => ({ success: false });
  const r = await run(AI_BODY, { conversationId: null });
  assert.equal(r.handled, false);
});

test("JSON embrulhado em cerca de código é aceito", async () => {
  state.aiResult = () => ({ success: true, text: '```json\n{"resposta":"Olá!","escalar":false,"intent":"local"}\n```' });
  const r = await run(AI_BODY);
  assert.deepEqual(r, { handled: true, replyMessage: "Olá!", intent: "faq_local", escalated: false, concluded: false });
});

test("intent ausente vira faq_outro; resposta tem trim", async () => {
  reply({ resposta: "  oi  ", escalar: false });
  const r = await run(AI_BODY);
  assert.equal(r.replyMessage, "oi");
  assert.equal(r.intent, "faq_outro");
});

test("'concluido' só vale quando não escala", async () => {
  reply({ resposta: "Tchau!", escalar: false, intent: "outro", concluido: true });
  assert.equal((await run(AI_BODY)).concluded, true);

  withBusinessHours(1);
  reply({ resposta: "Tchau!", escalar: true, motivo: "clinico", intent: "outro", concluido: true });
  assert.equal((await run(AI_BODY)).concluded, false);
});

test("'concluido' diferente de true (string, ausente) não conclui", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro", concluido: "true" });
  assert.equal((await run(AI_BODY)).concluded, false);
});

// ---------------------------------------------------------------------------
// Plano detectado
// ---------------------------------------------------------------------------
test("convênio dito pela família casa com o cadastrado (contém/contido, sem acento) e grava insurer_id na conversa", async () => {
  state.db.when("insurers", "select", { data: [{ id: "i1", name: "Amazônia Saúde" }, { id: "i2", name: "Unimed" }] });
  reply({ resposta: "ok", escalar: false, intent: "planos", convenio: "amazonia saude Belém" });
  await run(AI_BODY);
  const upd = updatesOf("twilio_conversations");
  assert.equal(upd.length, 1);
  assert.deepEqual(upd[0].payload, { insurer_id: "i1" });
  assert.equal(state.db.filterValue(upd[0], "eq", "id"), CONV);
});

test("convênio que não casa com nenhum cadastrado, curto demais ou em branco: nada é gravado", async () => {
  state.db.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }] });
  for (const convenio of ["Hapvida", "ab", "   ", null, 42]) {
    state.db.calls.length = 0;
    reply({ resposta: "ok", escalar: false, intent: "planos", convenio });
    await run(AI_BODY);
    assert.equal(updatesOf("twilio_conversations").length, 0, String(convenio));
  }
});

test("convênio sem conversa registrada não grava; erro do banco ao gravar é engolido", async () => {
  state.db.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }] });
  reply({ resposta: "ok", escalar: false, intent: "planos", convenio: "Unimed" });
  await run(AI_BODY, { conversationId: null });
  assert.equal(updatesOf("twilio_conversations").length, 0);

  await withConsoleCapture(async ({ errors }) => {
    state.db.when("twilio_conversations", "update", () => {
      throw new Error("db fora");
    });
    const r = await run(AI_BODY);
    assert.equal(r.handled, true);
    assert.equal(errors.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Emprego decidido pela IA
// ---------------------------------------------------------------------------
test("modelo diz 'emprego' sem marca explícita de trabalho: pergunta de desambiguação, não encerra a conversa", async () => {
  await withConsoleCapture(async ({ warns }) => {
    reply({ resposta: "Mandem o currículo por aqui", escalar: false, intent: "emprego" });
    const r = await run("a vaga está disponível?");
    assert.deepEqual(r, { handled: true, replyMessage: jobPure.JOB_AMBIGUOUS_REPLY, intent: "faq_emprego_duvida", escalated: false });
    assert.equal(updatesOf("twilio_conversations").length, 0);
    assert.equal(warns.length, 1);
  });
});

test("modelo diz 'emprego' com marca explícita: usa a resposta do modelo, encerra e conclui", async () => {
  reply({ resposta: "Veja o site", escalar: true, motivo: "clinico", intent: "emprego" });
  const r = await run("vocês têm vaga para psicóloga?");
  assert.deepEqual(r, { handled: true, replyMessage: "Veja o site", intent: "faq_emprego", escalated: false, concluded: true });
  assert.deepEqual(updatesOf("twilio_conversations")[0].payload, { status: "closed" });
  assert.equal(updatesOf("twilio_conversations").some((u) => "is_bot_active" in (u.payload as object)), false);
});

// ---------------------------------------------------------------------------
// Escalonamento
// ---------------------------------------------------------------------------
test("escalar=true: desliga o bot, pendente, motivo, zera foto de retomada e SLA, e avisa a equipe", async () => {
  withBusinessHours(1);
  reply({ resposta: "Chamei a equipe", escalar: true, motivo: "clinico", intent: "outro" });
  const r = await run(AI_BODY);
  assert.deepEqual(r, { handled: true, replyMessage: "Chamei a equipe", intent: "escalado_clinico", escalated: true, concluded: false });
  const upd = updatesOf("twilio_conversations")[0];
  const p = upd.payload as Record<string, unknown>;
  assert.equal(p.is_bot_active, false);
  assert.equal(p.status, "pending");
  assert.equal(p.escalation_reason, "clinico");
  assert.equal(p.handoff_resume, null);
  assert.equal(p.pending_sla_notified_at, null);
  assert.ok(p.escalated_at);
  assert.equal(state.db.filterValue(upd, "eq", "id"), CONV);
  assert.deepEqual(state.pushed, [CONV]);
});

test("motivo desconhecido ou ausente vira fora_da_base; os motivos válidos passam como vieram", async () => {
  withBusinessHours(1);
  for (const [motivo, expected] of [
    ["clinico", "clinico"],
    ["pediu_humano", "pediu_humano"],
    ["relatorio", "relatorio"],
    ["lista_espera", "lista_espera"],
    ["particular_agendar", "particular_agendar"],
    ["particular_supervisor", "particular_supervisor"],
    ["particular", "fora_da_base"],
    ["inventado", "fora_da_base"],
    [null, "fora_da_base"],
  ] as const) {
    state.db.calls.length = 0;
    reply({ resposta: "ok", escalar: true, motivo, intent: "outro", relatorio_dados: {} });
    const r = await run(AI_BODY);
    assert.equal(r.intent, `escalado_${expected}`, String(motivo));
    assert.equal((updatesOf("twilio_conversations")[0].payload as Record<string, unknown>).escalation_reason, expected);
  }
});

test("escalar só vale quando é exatamente true", async () => {
  reply({ resposta: "ok", escalar: "true", motivo: "clinico", intent: "outro" });
  const r = await run(AI_BODY);
  assert.equal(r.escalated, false);
  assert.equal(r.intent, "faq_outro");
  assert.equal(updatesOf("twilio_conversations").length, 0);
});

test("escalar sem conversa registrada: responde como escalado, mas não grava nem notifica", async () => {
  withBusinessHours(1);
  reply({ resposta: "ok", escalar: true, motivo: "clinico", intent: "outro" });
  const r = await run(AI_BODY, { conversationId: null });
  assert.equal(r.escalated, true);
  assert.equal(r.intent, "escalado_clinico");
  assert.equal(updatesOf("twilio_conversations").length, 0);
  assert.deepEqual(state.pushed, []);
});

test("fora do horário comercial: clínico, pediu_humano e fora_da_base ganham o aviso; relatório e lista de espera não", async () => {
  withBusinessHours(0);
  for (const [motivo, hasSuffix] of [
    ["clinico", true],
    ["pediu_humano", true],
    ["fora_da_base", true],
    ["relatorio", false],
    ["lista_espera", false],
  ] as const) {
    reply({ resposta: "ok", escalar: true, motivo, intent: "outro", relatorio_dados: {} });
    const r = await run(AI_BODY);
    assert.equal(r.replyMessage.endsWith(bot.OUT_OF_HOURS_ESCALATION_SUFFIX), hasSuffix, motivo);
  }
});

test("dentro do horário não acrescenta aviso; erro ao checar horário é tratado como dentro do horário", async () => {
  withBusinessHours(3);
  reply({ resposta: "ok", escalar: true, motivo: "clinico", intent: "outro" });
  assert.equal((await run(AI_BODY)).replyMessage, "ok");

  await withConsoleCapture(async ({ errors }) => {
    state.db.whenRpc("business_minutes_between", { error: { message: "rpc quebrou" } });
    const r = await run(AI_BODY);
    assert.equal(r.replyMessage, "ok");
    assert.equal(errors.length, 1);
  });
});

test("horário comercial: consulta business_minutes_between com janela de 1 minuto a partir de agora", async () => {
  withBusinessHours(1);
  reply({ resposta: "ok", escalar: true, motivo: "clinico", intent: "outro" });
  await run(AI_BODY);
  const rpc = state.db.rpcCalls[0];
  assert.equal(rpc.name, "business_minutes_between");
  const a = rpc.args as { p_from: string; p_to: string };
  assert.equal(a.p_from, NOW);
  assert.equal(new Date(a.p_to).getTime() - new Date(a.p_from).getTime(), 60_000);
});

test("isWithinBusinessHoursNow direto: minutos > 0 é dentro; nulo é fora", async () => {
  state.db.whenRpc("business_minutes_between", { data: null });
  assert.equal(await bot.isWithinBusinessHoursNow("c1"), false);
  state.db.whenRpc("business_minutes_between", { data: "2" });
  assert.equal(await bot.isWithinBusinessHoursNow("c1"), true);
});

test("escalateConversation direto grava a foto de retomada quando informada", async () => {
  const snapshot = { step: "intake_nome" } as never;
  await bot.escalateConversation(CONV, "pediu_humano", snapshot);
  const p = updatesOf("twilio_conversations")[0].payload as Record<string, unknown>;
  assert.equal(p.handoff_resume, snapshot);
  assert.equal(p.escalation_reason, "pediu_humano");
});

test("closeConversationAfterFinalReply só fecha: status closed, sem desligar o bot", async () => {
  await bot.closeConversationAfterFinalReply(CONV);
  assert.deepEqual(updatesOf("twilio_conversations")[0].payload, { status: "closed" });
});

// ---------------------------------------------------------------------------
// Pedido de relatório
// ---------------------------------------------------------------------------
const reportReply = (dados: Record<string, unknown> | null) =>
  reply({ resposta: "Anotado!", escalar: true, motivo: "relatorio", intent: "relatorio", relatorio_dados: dados });

test("relatório: escala e grava o aviso interno (canal portal) com os dados coletados", async () => {
  withBusinessHours(0);
  reportReply({ crianca: "Maria Silva", plano: "Unimed", carteirinha: "123", documento: "declaração", terapeuta: "Ana" });
  state.db.when("patients", "select", { data: [{ id: "p77" }] });
  const r = await run(AI_BODY, { guardianId: "g1" });
  assert.equal(r.intent, "escalado_relatorio");
  assert.equal(r.replyMessage, "Anotado!");
  const row = state.db.of("messages", "insert")[0].payload as Record<string, unknown>;
  assert.equal(row.channel, "portal");
  assert.equal(row.direction, "inbound");
  assert.equal(row.template_key, "relatorio_solicitado");
  assert.equal(row.patient_id, "p77");
  assert.equal(row.guardian_id, "g1");
  assert.equal(row.conversation_id, CONV);
  const body = String(row.body);
  assert.match(body, /Criança\/paciente: Maria Silva/);
  assert.match(body, /Plano de saúde: Unimed/);
  assert.match(body, /Nº do cartão do plano: 123/);
  assert.match(body, /Documento solicitado: declaração/);
  assert.match(body, /Terapeuta indicado pela família: Ana/);
  assert.match(body, /Cadastro localizado automaticamente/);
  const find = state.db.of("patients", "select")[0];
  assert.equal(state.db.filterValue(find, "ilike", "full_name"), "%Maria Silva%");
  assert.equal(state.db.filterValue(find, "limit", ""), 2);
});

test("relatório sem dados: campos 'não informado', sem linha de cartão e aviso de cadastro não localizado", async () => {
  reportReply(null);
  await run(AI_BODY);
  const body = String((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).body);
  assert.match(body, /Criança\/paciente: não informado/);
  assert.match(body, /Plano de saúde: não informado/);
  assert.doesNotMatch(body, /Nº do cartão/);
  assert.match(body, /Não foi possível localizar o cadastro automaticamente/);
  assert.equal(state.db.of("patients").length, 0);
});

test("relatório: nome ambíguo (2 pacientes), curto demais ou sem achado deixa patient_id nulo; patientId do contato tem prioridade", async () => {
  state.db.when("patients", "select", { data: [{ id: "a" }, { id: "b" }] });
  reportReply({ crianca: "Maria" });
  await run(AI_BODY);
  assert.equal((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).patient_id, null);

  state.db = createFakeDb();
  reportReply({ crianca: "Jo" });
  await run(AI_BODY);
  assert.equal(state.db.of("patients").length, 0);
  assert.equal((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).patient_id, null);

  state.db = createFakeDb();
  reportReply({ crianca: "Maria Silva" });
  await run(AI_BODY, { patientId: "known" });
  assert.equal((state.db.of("messages", "insert")[0].payload as Record<string, unknown>).patient_id, "known");
  assert.equal(state.db.of("patients").length, 0);
});

test("relatório é idempotente: já existe aviso não lido na conversa, não duplica", async () => {
  reportReply({ crianca: "Maria Silva" });
  state.db.when("messages", "select", { data: { id: "m1" } }, { match: (c: DbCall) => c.filters.some((f) => f.column === "template_key") });
  await run(AI_BODY);
  assert.equal(state.db.of("messages", "insert").length, 0);
  const chk = state.db.of("messages", "select").find((c) => c.filters.some((f) => f.column === "template_key"))!;
  assert.equal(state.db.filterValue(chk, "eq", "template_key"), "relatorio_solicitado");
  assert.equal(chk.filters.some((f) => f.method === "is" && f.column === "read_at" && f.value === null), true);
});

test("relatório: falha ao gravar o aviso é engolida; a família ainda recebe a resposta e a conversa fica escalada", async () => {
  await withConsoleCapture(async ({ errors }) => {
    reportReply({ crianca: "Maria Silva" });
    state.db.when("messages", "insert", () => {
      throw new Error("db fora");
    });
    const r = await run(AI_BODY);
    assert.equal(r.escalated, true);
    assert.equal(r.replyMessage, "Anotado!");
    assert.equal(errors.length, 1);
    assert.equal((updatesOf("twilio_conversations")[0].payload as Record<string, unknown>).escalation_reason, "relatorio");
  });
});

test("o aviso de relatório só sai quando o motivo é relatorio", async () => {
  withBusinessHours(1);
  reply({ resposta: "ok", escalar: true, motivo: "clinico", intent: "outro", relatorio_dados: { crianca: "Maria Silva" } });
  await run(AI_BODY);
  assert.equal(state.db.of("messages", "insert").length, 0);
});

// ---------------------------------------------------------------------------
// Fato fixo com humano na conversa
// ---------------------------------------------------------------------------
function seedFixedFact() {
  state.db.when("clinic_faq", "select", {
    data: [
      { question: "Onde fica?", answer: "Ficamos no Parque Shopping.", keywords: ["endereço", "onde fica"], category: "local", audience: "ambos" },
      { question: "Convênios?", answer: "Atendemos convênios variados.", keywords: ["convenios"], category: "planos", audience: "ambos" },
    ],
  });
}

test("fato fixo (endereço) é respondido com humano na conversa, sem IA", async () => {
  seedFixedFact();
  const r = await bot.answerFixedFactWhileHumanHandling({ body: "Qual o endereço?", conversationId: CONV });
  assert.deepEqual(r, { replyMessage: "Ficamos no Parque Shopping.", intent: "faq_fato_fixo_com_humano" });
  const q = state.db.of("messages", "select")[0];
  assert.equal(state.db.filterValue(q, "eq", "direction"), "outbound");
  assert.equal(state.db.filterValue(q, "eq", "sender_type"), "agent");
  assert.equal(state.db.filterValue(q, "gte", "sent_at"), new Date(new Date(NOW).getTime() - 2 * 60 * 1000).toISOString());
});

test("fato fixo: não responde se a equipe escreveu nos últimos 2 min", async () => {
  seedFixedFact();
  state.db.when("messages", "select", { data: [{ id: "m1" }] });
  assert.equal(await bot.answerFixedFactWhileHumanHandling({ body: "Qual o endereço?", conversationId: CONV }), null);
});

test("fato fixo: só categorias local/horarios; sem conversa ou sem texto devolve null sem consultar", async () => {
  seedFixedFact();
  assert.equal(await bot.answerFixedFactWhileHumanHandling({ body: "quais convenios?", conversationId: CONV }), null);
  assert.equal(await bot.answerFixedFactWhileHumanHandling({ body: "Qual o endereço?", conversationId: null }), null);
  assert.equal(await bot.answerFixedFactWhileHumanHandling({ body: "   ", conversationId: CONV }), null);
});

// ---------------------------------------------------------------------------
// Persona da recepção no prompt (docs/superpowers/specs/2026-12-14-persona-chatbot-design.md)
// ---------------------------------------------------------------------------
test("persona: o prompt traz a voz da recepção e o bloco de tratamento no lugar da abertura antiga", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  assert.match(sys, /QUEM VOCÊ É E COMO FALA/);
  assert.match(sys, /COMO TRATAR ESTA PESSOA E SAUDAR/);
  assert.match(sys, /NUNCA nega ser a assistente virtual/);
  assert.doesNotMatch(sys, /Você é a assistente virtual acolhedora/);
});

test("persona: as regras mantêm a numeração (outras regras e testes citam por número)", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  assert.match(sys, /\n5\. NUNCA INVENTE/);
  assert.match(sys, /\n16\. PLANO QUE NÃO ATENDEMOS/);
  assert.match(sys, /\n17\. LISTA DE ESPERA/);
});

test("persona: a regra 4 limita a um 💙 por mensagem e a lista antiga de emojis saiu", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  const sys = state.aiCalls[0].systemInstruction;
  const rule4 = sys.slice(sys.indexOf("\n4. "), sys.indexOf("\n5. "));
  assert.match(rule4, /um 💙/);
  assert.match(rule4, /nenhum/i);
  assert.doesNotMatch(sys, /🧩, 🎈, 🌱, 🤝, ✨/);
});

test("persona: responsável com vínculo mãe entra como senhora, só com o primeiro nome", async () => {
  state.db.when("guardians", "select", { data: [{ id: "g1", full_name: "Maria Souza", relationship: "mae", phone: PHONE }] });
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY, { guardianId: "g1" });
  const sys = state.aiCalls[0].systemInstruction;
  assert.match(sys, /Trate esta pessoa por "senhora"/);
  assert.match(sys, /Maria/);
  assert.doesNotMatch(sys, /Souza/);
});

test("persona: diminutivo escrito pela IA não chega à família nem volta pelo histórico", async () => {
  state.db.when("messages", "select", { data: [{ body: "Boa tarde mãezinha, vou verificar", sender_type: "agent", sent_at: "2026-11-10T11:00:00Z", intent: null }] });
  reply({ resposta: "Bom dia, mãezinha! Vou verificar.", escalar: false, intent: "outro" });
  const r = await run(AI_BODY);
  assert.equal(r.replyMessage, "Bom dia! Vou verificar.");
  assert.doesNotMatch(JSON.stringify(state.aiCalls[0].conversationHistory), /mãezinha/i);
  assert.match(JSON.stringify(state.aiCalls[0].conversationHistory), /Boa tarde, vou verificar/);
});

test("persona: lead sem guardianId não consulta responsáveis e fica sem tratamento", async () => {
  reply({ resposta: "ok", escalar: false, intent: "outro" });
  await run(AI_BODY);
  assert.equal(state.db.of("guardians", "select").length, 0);
  assert.match(state.aiCalls[0].systemInstruction, /Não use tratamento/);
});

test("persona: falha ao ler o responsável não derruba a resposta do bot", async () => {
  state.db.when("guardians", "select", { data: null, error: { message: "boom" } });
  reply({ resposta: "Claro!", escalar: false, intent: "outro" });
  const quiet = mock.method(console, "error", () => {});
  const r = await run(AI_BODY, { guardianId: "g1" });
  quiet.mock.restore();
  assert.equal(r.handled, true);
  assert.equal(r.replyMessage, "Claro!");
  assert.match(state.aiCalls[0].systemInstruction, /Não use tratamento/);
});
