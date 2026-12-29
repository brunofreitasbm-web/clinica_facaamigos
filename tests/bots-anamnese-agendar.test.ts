// Caracterização de lib/twilio-anamnesis-bot.ts (fluxo AGENDAR por WhatsApp): transições de etapa,
// perguntas, validações e o que cada etapa grava em chatbot_sessions.collected_data.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, statefulSession, twilioModuleMock, type Call } from "./helpers/bots-anamnese-fake-supabase.ts";
import {
  DUPLICATE_MEDIA_REPLY,
  PARTIAL_UNSUPPORTED_NOTE,
  RETRY_MEDIA_REPLY,
  UNSUPPORTED_MEDIA_REPLY,
} from "../lib/whatsapp-media-pure.ts";

const NOW_ISO = "2026-11-09T14:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const PHONE = "+5511999990000";
const HANDOFF = "Certo! 💙 Chamei a nossa equipe, que continua o atendimento por aqui em horário comercial.";
const NOT_HANDLED = { handled: false, replyMessage: "" };

const fake = createFakeSupabase();
let drafts: { phone: string; data: any; step: string }[] = [];
let draftFiles: any[] = [];
let mediaCalls: any[] = [];
let mediaResult: any;
let leadUpserts: any[] = [];
let leadUpsertResult: any = { patientId: "pat-1" };
let enriched: string[] = [];
let afterLabels: string[] = [];
let menuCalls: any[] = [];

const okMedia = (paths: string[], extra: Record<string, unknown> = {}) => ({
  saved: paths.length,
  duplicates: 0,
  contentDuplicates: 0,
  unsupported: 0,
  failed: 0,
  patientId: "pat-1",
  documentIds: paths.map((_, i) => `doc-${i}`),
  storagePaths: paths,
  adopted: 0,
  ...extra,
});

let loaded: Promise<typeof import("@/lib/twilio-anamnesis-bot")> | null = null;
async function load() {
  if (loaded) return loaded;
  loaded = loadFresh();
  return loaded;
}
async function loadFresh() {
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fake.client } });
  mock.module("@/lib/twilio", { namedExports: twilioModuleMock() });
  mock.module("@/lib/after-response", {
    namedExports: {
      runAfterResponse: (label: string, task: () => Promise<unknown>) => {
        afterLabels.push(label);
        void task();
        return true;
      },
    },
  });
  mock.module("@/lib/whatsapp-lead", {
    namedExports: {
      upsertWhatsappLead: async (p: unknown) => {
        leadUpserts.push(p);
        return leadUpsertResult;
      },
      registerLeadMedia: async (p: unknown) => {
        mediaCalls.push(p);
        return typeof mediaResult === "function" ? mediaResult(p) : mediaResult;
      },
      enrichLeadFromDocuments: async (id: string) => void enriched.push(id),
    },
  });
  mock.module("@/lib/registration-drafts-bot", {
    namedExports: {
      syncBotDraft: async (p: { phone: string; data: unknown; step: string }) => {
        drafts.push({ phone: p.phone, data: structuredClone(p.data), step: p.step });
      },
      registerBotDraftFiles: async (p: unknown) => void draftFiles.push(p),
    },
  });
  mock.module("@/lib/welcome-menu", {
    namedExports: {
      sendMainMenu: async (p: unknown) => {
        menuCalls.push(p);
        return { replyMessage: "MENU PRINCIPAL" };
      },
      sendParticularMenu: async (p: unknown) => {
        menuCalls.push(p);
        return { handled: true, replyMessage: "MENU PARTICULAR", intent: "menu_particular" };
      },
    },
  });
  return import("@/lib/twilio-anamnesis-bot");
}

function defaults() {
  fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }, { id: "i2", name: "Particular" }, { id: "i3", name: "Amil" }], error: null });
  fake.when("specialties", "select", {
    data: [
      { value: "psicologia_aba", label: "Psicologia ABA" },
      { value: "fonoaudiologia", label: "Fonoaudiologia" },
      { value: "terapia_ocupacional", label: "Terapia Ocupacional" },
    ],
    error: null,
  });
}
function resetFake() {
  fake.reset();
  defaults();
}

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  fake.reset();
  drafts = [];
  draftFiles = [];
  mediaCalls = [];
  mediaResult = okMedia(["leads/p/a.jpg"]);
  leadUpserts = [];
  leadUpsertResult = { patientId: "pat-1" };
  enriched = [];
  afterLabels = [];
  menuCalls = [];
  defaults();
});
afterEach(() => {
  loaded = null;
  mock.timers.reset();
  mock.reset();
});

function silence<T>(fn: () => Promise<T>) {
  const orig = console.error;
  const errs: unknown[][] = [];
  console.error = (...a: unknown[]) => void errs.push(a);
  return fn().finally(() => (console.error = orig)).then((v) => ({ v, errs }));
}

type RunOpts = {
  data?: Record<string, any>;
  media?: { url: string; contentType?: string }[];
  mediaUrl0?: string;
  conversationId?: string | null;
  session?: Record<string, any>;
};

/** Executa UMA mensagem numa sessão já posicionada em `step`. */
async function run(step: string | null, body: string, o: RunOpts = {}) {
  const { processAnamnesisChatbotStep } = await load();
  const st = statefulSession(fake, step === null ? null : { phone_number: PHONE, current_step: step, collected_data: o.data ?? {}, flow: null, lead_id: null, ...o.session });
  const r = await processAnamnesisChatbotStep({
    from: "whatsapp:+5511999990000",
    body,
    media: o.media,
    mediaUrl0: o.mediaUrl0,
    conversationId: o.conversationId,
  });
  const sessionUpdates = fake.of("chatbot_sessions", "update");
  return { r, st, last: sessionUpdates.at(-1)?.payload as any, sessionUpdates, writes: fake.calls.filter((c) => c.op !== "select") };
}
const img = (...u: string[]) => u.map((url) => ({ url, contentType: "image/jpeg" }));

// ================================================================ início do fluxo

test("startAnamnesisFlow: abre o AGENDAR (upsert por telefone) em awaiting_plan e devolve a pergunta do plano", async () => {
  const { startAnamnesisFlow } = await load();
  const question = await startAnamnesisFlow("11999990000");
  assert.equal(question, "Qual é o *plano de saúde* da criança ou adolescente?\n\n*1* - Unimed\n*2* - Amil\n*3* - Outro plano\n*4* - Não tenho plano\n\nResponda com o *número* ou o nome do plano.");
  const up = fake.of("chatbot_sessions", "upsert")[0];
  assert.deepEqual(up.payload, {
    phone_number: PHONE,
    current_step: "awaiting_plan",
    collected_data: { started_at: NOW_ISO },
    updated_at: NOW_ISO,
  });
  assert.deepEqual(up.options, { onConflict: "phone_number" });
});

test("sem sessão: cria a sessão idle e, sem comando, não trata a mensagem", async () => {
  const { r, writes } = await run(null, "oi");
  assert.deepEqual(r, NOT_HANDLED);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].payload, { phone_number: PHONE, current_step: "idle", collected_data: {} });
});

test("sem sessão e com AGENDAR: cria a sessão e já pergunta o plano", async () => {
  const { r, st } = await run(null, "AGENDAR");
  assert.equal(r.handled, true);
  assert.equal(st.row?.current_step, "awaiting_plan");
});

for (const body of ["AGENDAR", "agendar!", "Anamnese", " agendar "]) {
  test(`idle + '${body.trim()}' abre o fluxo, grava started_at e pergunta o plano antes dos nomes`, async () => {
    const { r, st } = await run("idle", body);
    assert.equal(r.handled, true);
    assert.match(r.replyMessage, /^Vamos agendar a avaliação! 🧩\n\nQual é o \*plano de saúde\*/);
    assert.match(r.replyMessage, /responda VOLTAR/);
    assert.equal(st.row?.current_step, "awaiting_plan");
    assert.deepEqual(st.row?.collected_data, { started_at: NOW_ISO });
  });
}

test("completed também aceita um novo AGENDAR", async () => {
  const { st } = await run("completed", "agendar");
  assert.equal(st.row?.current_step, "awaiting_plan");
});

test("idle: frase livre que menciona agendar NÃO abre o fluxo (vai para o menu)", async () => {
  const { r, writes } = await run("idle", "Quero agendar uma avaliação (vim pelo site)");
  assert.deepEqual(r, NOT_HANDLED);
  assert.equal(writes.length, 0);
});

test("idle: ATENDENTE chama a equipe sem gravar nem zerar nada", async () => {
  const { r, writes } = await run("idle", "atendente");
  assert.deepEqual(r, { handled: true, escalate: true, replyMessage: HANDOFF });
  assert.equal(writes.length, 0);
  assert.equal(drafts.length, 0);
});

test("etapas de outros bots não são tratadas", async () => {
  for (const step of ["pre_anamnesis_q0", "intake_awaiting_documents", "eval_offer_awaiting_choice", "absence_x", "foo"]) {
    resetFake();
    const { r, writes } = await run(step, "oi");
    assert.deepEqual(r, NOT_HANDLED, step);
    assert.equal(writes.length, 0);
  }
});

// ================================================================ saída em qualquer etapa

test("ATENDENTE durante a coleta: guarda o rascunho, zera a sessão e devolve escalonamento com foto da etapa", async () => {
  const { r, sessionUpdates } = await run("awaiting_child_name", "atendente", { data: { guardian_name: "Maria Silva" } });
  assert.equal(r.handled, true);
  assert.equal(r.escalate, true);
  assert.equal(r.replyMessage, HANDOFF);
  assert.equal(r.resume?.step, "awaiting_child_name");
  assert.deepEqual(r.resume?.collected_data, { guardian_name: "Maria Silva" });
  assert.equal(r.resume?.captured_at, NOW_ISO);
  assert.equal(r.resume?.offered_at, null);
  assert.deepEqual(drafts, [{ phone: PHONE, data: { guardian_name: "Maria Silva" }, step: "awaiting_child_name" }]);
  assert.deepEqual(sessionUpdates[0].payload, { current_step: "idle", collected_data: {}, updated_at: NOW_ISO });
});

test("ATENDENTE em etapa antiga: o rascunho recebe a etapa gravada e a foto usa a etapa canônica", async () => {
  const { r } = await run("awaiting_has_laudo", "humano", { data: { child_name: "Ana" } });
  assert.equal(drafts[0].step, "awaiting_has_laudo");
  assert.equal(r.resume?.step, "awaiting_laudo");
});

test("ATENDENTE depois do envio (pending_supervisor): não zera a sessão e não há retomada", async () => {
  const { r, writes } = await run("pending_supervisor", "atendente");
  assert.equal(r.escalate, true);
  assert.equal(r.resume, null);
  assert.equal(writes.length, 0);
  assert.equal(drafts.length, 0);
});

test("pedido de atendente em frase solta escala; com anexo na mensagem NÃO escala", async () => {
  const phrase = "queria falar com alguém sobre a guia da minha filha";
  const a = await run("awaiting_plan", phrase);
  assert.equal(a.r.escalate, true);
  resetFake();
  const b = await run("awaiting_plan", phrase, { media: img("u1") });
  assert.equal(b.r.escalate, undefined);
  resetFake();
  const c = await run("awaiting_plan", phrase, { mediaUrl0: "u0" });
  assert.equal(c.r.escalate, undefined);
});

test("VOLTAR durante a coleta: guarda rascunho, zera sessão e reabre o menu com a conversa", async () => {
  const { r, sessionUpdates } = await run("awaiting_plan", "voltar", { data: { child_name: "Ana" }, conversationId: "conv-7" });
  assert.deepEqual(r, { handled: true, replyMessage: "MENU PRINCIPAL" });
  assert.deepEqual(menuCalls, [{ phone: PHONE, conversationId: "conv-7" }]);
  assert.equal(drafts[0].step, "awaiting_plan");
  assert.deepEqual(sessionUpdates[0].payload, { current_step: "idle", collected_data: {}, updated_at: NOW_ISO });
});

test("VOLTAR sem conversationId passa null ao menu", async () => {
  await run("awaiting_plan", "menu");
  assert.deepEqual(menuCalls, [{ phone: PHONE, conversationId: null }]);
});

for (const word of ["parar", "sair", "cancelar", "parar atendimento"]) {
  test(`'${word}' durante a coleta: guarda rascunho, zera sessão e explica como retomar`, async () => {
    const { r, sessionUpdates } = await run("awaiting_documents", word, { data: { child_name: "Ana" } });
    assert.deepEqual(r, { handled: true, replyMessage: "Tudo bem, paramos por aqui. 💙 Quando quiser retomar, é só responder *AGENDAR*." });
    assert.equal(drafts[0].step, "awaiting_documents");
    assert.equal(sessionUpdates[0].payload.current_step, "idle");
    assert.deepEqual(sessionUpdates[0].payload.collected_data, {});
  });
}

test("VOLTAR e PARAR depois do envio (pending_supervisor) não saem do fluxo: devolvem o status", async () => {
  for (const word of ["voltar", "parar"]) {
    resetFake();
    const { r, writes } = await run("pending_supervisor", word);
    assert.equal(r.replyMessage.startsWith("Sua solicitação está em análise"), true, word);
    assert.equal(writes.length, 0);
    assert.equal(menuCalls.length, 0);
  }
});

test("PARAR em awaiting_slot_selection também não sai do fluxo (cai na validação do número)", async () => {
  const { r } = await run("awaiting_slot_selection", "parar", { data: { available_slots: [] } });
  assert.match(r.replyMessage, /^Opção inválida/);
});

// ================================================================ nomes

test("responsável: nome sem sobrenome, frase de pergunta ou com ponto de interrogação são recusados sem gravar", async () => {
  for (const body of ["Maria", "Qual o endereço da clínica", "Maria Silva?", "", "oi tudo bem", "Quero marcar consulta"]) {
    resetFake();
    const { r, writes } = await run("awaiting_guardian_name", body);
    assert.equal(r.replyMessage, "Preciso do seu nome completo, com sobrenome:", body);
    assert.equal(writes.length, 0, body);
  }
});

test("responsável: nome válido é gravado (normalizado), avança e espelha no rascunho", async () => {
  const { r, last } = await run("awaiting_guardian_name", "  maria da silva ");
  assert.equal(last.current_step, "awaiting_child_name");
  const stored = last.collected_data.guardian_name;
  assert.equal(stored.toLowerCase(), "maria da silva");
  assert.equal(r.replyMessage, `Obrigado, *${stored}*! 💙\n\nQual o *nome completo da criança ou adolescente* que fará a avaliação?`);
  assert.deepEqual(drafts[0], { phone: PHONE, data: { guardian_name: stored }, step: "awaiting_child_name" });
});

test("etapa legada de CPF: guarda o CPF só se tiver 11 dígitos e segue para o nome da criança", async () => {
  const ok = await run("awaiting_guardian_cpf", "123.456.789-09", { data: { guardian_name: "Maria Silva", guardian_email_asked_again: true } });
  assert.equal(ok.last.collected_data.guardian_cpf, "12345678909");
  assert.equal("guardian_email_asked_again" in ok.last.collected_data, false);
  assert.equal(ok.last.current_step, "awaiting_child_name");
  assert.match(ok.r.replyMessage, /^Anotado! ✅\n\nQual o \*nome completo da criança/);
  resetFake();
  const bad = await run("awaiting_guardian_cpf", "123", { data: {} });
  assert.equal("guardian_cpf" in bad.last.collected_data, false);
  assert.equal(bad.last.current_step, "awaiting_child_name");
});

test("etapa legada de e-mail: guarda e-mail válido (minúsculo); inválido é ignorado e o fluxo segue", async () => {
  const ok = await run("awaiting_guardian_email", "Maria@Exemplo.com", { data: {} });
  assert.equal(ok.last.collected_data.guardian_email, "maria@exemplo.com");
  resetFake();
  const bad = await run("awaiting_guardian_email", "nao tenho", { data: {} });
  assert.equal("guardian_email" in bad.last.collected_data, false);
  assert.equal(bad.last.current_step, "awaiting_child_name");
});

test("criança: nome inválido é recusado; válido grava child_name e pergunta o nascimento com o nome", async () => {
  const bad = await run("awaiting_child_name", "Ana");
  assert.equal(bad.r.replyMessage, "Preciso do nome completo da criança ou adolescente, com sobrenome:");
  assert.equal(bad.writes.length, 0);
  resetFake();
  const ok = await run("awaiting_child_name", "ana souza lima");
  assert.equal(ok.last.current_step, "awaiting_child_birth_date");
  const name = ok.last.collected_data.child_name;
  assert.equal(ok.r.replyMessage, `Qual a *data de nascimento* de ${name}? (DD/MM/AAAA)`);
});

// ================================================================ nascimento

for (const body of ["15-03-2018", "2018/03/15", "31/02/2018", "01/01/2027", "32/01/2018", "00/10/2018", "abc", "15/03/18", "10/11/2026"]) {
  test(`nascimento inválido '${body}' (formato, calendário ou futuro) é recusado sem gravar`, async () => {
    const { r, writes } = await run("awaiting_child_birth_date", body, { data: { child_name: "Ana Souza" } });
    assert.equal(r.replyMessage, "Data inválida. Informe no formato DD/MM/AAAA (ex: 15/03/2018):");
    assert.equal(writes.length, 0);
  });
}

test("nascimento: aceita dia/mês com 1 dígito e grava em ISO; pergunta o plano listando os convênios (sem Particular)", async () => {
  const { r, last } = await run("awaiting_child_birth_date", "5/3/2018", { data: { child_name: "Ana Souza" } });
  assert.equal(last.collected_data.child_birth_date, "2018-03-05");
  assert.equal(last.current_step, "awaiting_plan");
  assert.equal(
    r.replyMessage,
    "Anotado! 🧩 Qual é o *plano de saúde* da criança ou adolescente?\n\n*1* - Unimed\n*2* - Amil\n*3* - Outro plano\n*4* - Não tenho plano\n\nResponda com o *número* ou o nome do plano.",
  );
});

test("nascimento: hoje (09/11/2026) é aceito", async () => {
  const { last } = await run("awaiting_child_birth_date", "09/11/2026");
  assert.equal(last.collected_data.child_birth_date, "2026-11-09");
});

test("nascimento: sem convênios ativos a lista fica só com 'Outro plano' e 'Não tenho plano'", async () => {
  resetFake();
  fake.when("insurers", "select", { data: [], error: null });
  const { r } = await run("awaiting_child_birth_date", "15/03/2018");
  assert.match(r.replyMessage, /\*1\* - Outro plano\n\*2\* - Não tenho plano/);
});

test("nascimento: plano já respondido no começo não é perguntado de novo", async () => {
  const { r } = await run("awaiting_child_birth_date", "15/03/2018", { data: { child_name: "Ana Souza", insurer_id: "i3" } });
  assert.match(r.replyMessage, /^Anotado! 🧩\n\nQuais terapias vocês procuram para Ana Souza/);
  const irmao = await run("awaiting_child_birth_date", "15/03/2018", { data: { child_name: "Bia Souza", insurer_id: "i3", sibling_index: 1 } });
  assert.match(irmao.r.replyMessage, /pelo plano \*Amil\*\. Confirma\?/);
});

test("nascimento: plano identificado na conversa (twilio_conversations.insurer_id) também é confirmado", async () => {
  fake.when("twilio_conversations", "select", { data: { insurer_id: "i1" }, error: null });
  const { r } = await run("awaiting_child_birth_date", "15/03/2018", { conversationId: "conv-1" });
  assert.match(r.replyMessage, /pelo plano \*Unimed\*/);
  assert.equal(fake.filterVal(fake.of("twilio_conversations", "select")[0], "id"), "conv-1");
});

test("nascimento: insurer_id da sessão que não é convênio ativo é ignorado; particular já respondido segue para as terapias", async () => {
  const a = await run("awaiting_child_birth_date", "15/03/2018", { data: { insurer_id: "inexistente" } });
  assert.match(a.r.replyMessage, /Qual é o \*plano de saúde\*/);
  resetFake();
  fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }], error: null });
  const b = await run("awaiting_child_birth_date", "15/03/2018", { data: { insurer_id: "i1", is_private: true } });
  assert.match(b.r.replyMessage, /Quais terapias/);
});

test("loadActiveInsurers: consulta só convênios ativos da clínica e descarta 'Particular' (qualquer caixa)", async () => {
  const { loadActiveInsurers } = await load();
  resetFake();
  fake.when("insurers", "select", { data: [{ id: "1", name: "PARTICULAR" }, { id: "2", name: "Bradesco" }], error: null });
  const list = await loadActiveInsurers(fake.client);
  assert.deepEqual(list, [{ id: "2", name: "Bradesco" }]);
  const q = fake.of("insurers", "select")[0];
  assert.equal(fake.filterVal(q, "active"), true);
  assert.ok(fake.filterVal(q, "clinic_id"));
});

// ================================================================ plano

test("plano: PARTICULAR marca is_private e já pergunta as terapias (etapa persistida)", async () => {
  const { r, last } = await run("awaiting_plan", "particular", { data: { guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-05" } });
  assert.equal(last.collected_data.is_private, true);
  assert.equal(last.current_step, "awaiting_therapies");
  assert.match(r.replyMessage, /^Quais terapias vocês procuram para Ana Souza\? Pode responder mais de uma \(ex\.: \*1 e 3\*\)\.\n\n1\. \*Psicologia ABA\*\n2\. \*Fonoaudiologia\*\n3\. \*Terapia Ocupacional\*\n\nSe ainda não souber, responda \*NÃO SEI\*/);
});

test("plano: convênio atendido grava is_private=false, id e nome, atualiza a conversa e pergunta terapias com prefixo", async () => {
  const { r, last } = await run("awaiting_plan", "Unimed", { data: { guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-05" }, conversationId: "conv-1" });
  assert.equal(last.collected_data.is_private, false);
  assert.equal(last.collected_data.insurer_id, "i1");
  assert.equal(last.collected_data.insurer_name, "Unimed");
  assert.match(r.replyMessage, /^Perfeito, atendemos \*Unimed\*! 💙\n\nQuais terapias/);
  const conv = fake.of("twilio_conversations", "update")[0];
  assert.deepEqual(conv.payload, { insurer_id: "i1" });
  assert.equal(fake.filterVal(conv, "id"), "conv-1");
});

test("plano: sem conversationId não atualiza twilio_conversations", async () => {
  await run("awaiting_plan", "Amil");
  assert.equal(fake.of("twilio_conversations", "update").length, 0);
});

test("plano: resposta casa o nome mesmo dentro de frase ('é pelo plano unimed')", async () => {
  const { last } = await run("awaiting_plan", "é pelo plano unimed");
  assert.equal(last.collected_data.insurer_id, "i1");
});

test("plano: PARTICULAR com plano já identificado é bloqueado (troca passa pela equipe) e nada é gravado", async () => {
  const { r, writes } = await run("awaiting_plan", "particular", { data: { insurer_id: "i1" } });
  assert.equal(
    r.replyMessage,
    "Já identificamos que o atendimento é pelo plano *Unimed*, então não conseguimos seguir como particular por aqui. 💙\n\nResponda *Unimed* para continuar. Para voltar ao menu, responda *VOLTAR*.",
  );
  assert.equal(writes.length, 0);
});

test("plano: convênio não atendido convida para a conversa de orientação gratuita (sem valores, reembolso ou liminar)", async () => {
  const a = await run("awaiting_plan", "Bradesco Saúde");
  assert.equal(
    a.r.replyMessage,
    "Hoje não atendemos o plano *Bradesco Saúde* diretamente, mas existem possibilidades que podemos avaliar com você. 💙\n\n" +
      "Não deixe o atendimento do seu filho ou da sua filha esperando: venha para uma *conversa de orientação gratuita* com a nossa equipe, aqui na clínica, e saiba mais.\n\n" +
      "Para marcar, responda *QUERO*. Se o plano for outro, responda o nome dele (atendemos *Unimed*, *Amil*). Para seguir pelo particular, responda *PARTICULAR*. Para voltar ao menu, responda *VOLTAR*.",
  );
  assert.equal(a.last.current_step, "awaiting_plan");
  assert.equal(a.last.collected_data.orientation_offered, true);
  assert.doesNotMatch(a.r.replyMessage, /reembolso|liminar|R\$/i);
  resetFake();
  const b = await run("awaiting_plan", "Bradesco Saúde", { data: { insurer_id: "i1" } });
  assert.match(b.r.replyMessage, /Para marcar, responda \*QUERO\*\./);
  assert.match(b.r.replyMessage, /Para voltar ao menu, responda \*VOLTAR\*\.$/);
  assert.doesNotMatch(b.r.replyMessage, /PARTICULAR/);
});

test("plano: QUERO depois do convite escala para a recepção e encerra o fluxo (sem engolir como nome de plano)", async () => {
  const { r, writes } = await run("awaiting_plan", "QUERO", { data: { child_name: "Ana", orientation_offered: true } });
  assert.equal(r.escalate, true);
  assert.match(r.replyMessage, /conversa de orientação gratuita/);
  assert.equal(drafts.length, 1);
  assert.ok(writes.some((w) => w.table === "chatbot_sessions"), "sessão é reiniciada");
});

test("plano: QUERO sem convite prévio não escala; 'não quero' depois do convite também não", async () => {
  const a = await run("awaiting_plan", "quero");
  assert.equal(a.r.escalate, undefined);
  resetFake();
  const b = await run("awaiting_plan", "não quero", { data: { orientation_offered: true } });
  assert.equal(b.r.escalate, undefined);
});

test("plano: depois do convite, informar um plano atendido segue o fluxo e limpa a marca", async () => {
  const { last } = await run("awaiting_plan", "Unimed", { data: { child_name: "Ana", orientation_offered: true } });
  assert.equal(last.collected_data.insurer_id, "i1");
  assert.equal(last.collected_data.orientation_offered, undefined);
});

test("plano: resposta inválida repete a lista; conversa solta não vira nome de plano", async () => {
  for (const body of ["sim", "bom dia", "não quero", "atende pelo bradesco?"]) {
    resetFake();
    const a = await run("awaiting_plan", body);
    assert.equal(a.r.replyMessage, "Para seguir, preciso saber qual é o plano. 💙\n\n*1* - Unimed\n*2* - Amil\n*3* - Outro plano\n*4* - Não tenho plano\n\nResponda com o *número* ou o nome do plano.", body);
    assert.equal(a.writes.length, 0, body);
  }
  resetFake();
  const b = await run("awaiting_plan", "sim", { data: { insurer_id: "i1" } });
  assert.match(b.r.replyMessage, /^Perfeito, atendemos \*Unimed\*/);
});

test("plano: 'convênio' genérico cai na resposta inválida (pede o nome do plano)", async () => {
  const { r } = await run("awaiting_plan", "convênio");
  assert.match(r.replyMessage, /^Para seguir, preciso saber qual é o plano/);
});

test("etapa legada de modo de pagamento é tratada como pergunta do plano", async () => {
  const { last } = await run("awaiting_payment_mode", "particular");
  assert.equal(last.collected_data.is_private, true);
});

// ================================================================ terapias

test("terapias: números da lista viram valores e rótulos e o convênio segue para documentos", async () => {
  const { r, last } = await run("awaiting_therapies", "1 e 3", { data: { child_name: "Ana Souza", is_private: false, therapies_reasked: true, docs_ack_sent: true } });
  assert.deepEqual(last.collected_data.therapies, ["psicologia_aba", "terapia_ocupacional"]);
  assert.deepEqual(last.collected_data.therapies_labels, ["Psicologia ABA", "Terapia Ocupacional"]);
  assert.equal("therapies_reasked" in last.collected_data, false);
  assert.equal("docs_ack_sent" in last.collected_data, false);
  assert.equal(last.collected_data.docs_started_at, NOW_ISO);
  assert.equal(last.current_step, "awaiting_documents");
  assert.equal(
    r.replyMessage,
    "Agora os documentos de Ana Souza. Pode mandar tudo por aqui, em foto ou PDF:\n\n• *Laudo* (ou pedido médico com CID)\n• *Carteirinha* do plano (frente e verso)\n• *RG ou CNH* do responsável\n\nA guia autorizada é opcional. Quando terminar, responda *PRONTO*. Se ainda não tiver, responda *NÃO TENHO*.",
  );
});

test("terapias: apelido (fono) também vale", async () => {
  const { last } = await run("awaiting_therapies", "fono", { data: { is_private: false } });
  assert.deepEqual(last.collected_data.therapies, ["fonoaudiologia"]);
});

test("terapias: primeira resposta ilegível pergunta de novo (marca therapies_reasked e mantém a etapa)", async () => {
  const { r, last } = await run("awaiting_therapies", "blablabla", { data: { child_name: "Ana Souza" } });
  assert.equal(last.current_step, "awaiting_therapies");
  assert.equal(last.collected_data.therapies_reasked, true);
  assert.match(r.replyMessage, /^Não consegui identificar a terapia\. 💙 Responda com o número da lista \(ex\.: \*1 e 2\*\) ou \*NÃO SEI\*\.\n\nQuais terapias vocês procuram para Ana Souza\?/);
});

test("terapias: segunda resposta ilegível guarda o texto livre (200 chars) e segue sem terapia", async () => {
  const long = "x".repeat(300);
  const { last } = await run("awaiting_therapies", long, { data: { therapies_reasked: true, is_private: false } });
  assert.equal(last.collected_data.therapies_text, "x".repeat(200));
  assert.equal("therapies" in last.collected_data, false);
  assert.equal("therapies_reasked" in last.collected_data, false);
  assert.equal(last.current_step, "awaiting_documents");
});

test("terapias: 'não sei' segue sem terapia e sem texto livre", async () => {
  const { last } = await run("awaiting_therapies", "não sei", { data: { is_private: false } });
  assert.equal("therapies" in last.collected_data, false);
  assert.equal("therapies_text" in last.collected_data, false);
  assert.equal(last.current_step, "awaiting_documents");
});

test("terapias: sem catálogo ativo uma resposta ilegível NÃO repergunta e vai direto adiante", async () => {
  resetFake();
  fake.when("specialties", "select", { data: [], error: null });
  const { last } = await run("awaiting_therapies", "blablabla", { data: { is_private: false } });
  assert.equal(last.collected_data.therapies_text, "blablabla");
  assert.equal(last.current_step, "awaiting_documents");
});

test("terapias: consulta o catálogo só com as terapias do bot, ativas, ordenadas por sort_order e value", async () => {
  await run("awaiting_therapies", "1", { data: { is_private: false } });
  const q = fake.of("specialties", "select")[0];
  assert.equal(fake.filterVal(q, "active"), true);
  assert.deepEqual(fake.filterVal(q, "value", "in"), ["psicologia_aba", "fonoaudiologia", "terapia_ocupacional", "fisioterapia", "musicoterapia", "psicopedagogia", "nutricao"]);
  assert.deepEqual(q.modifiers.filter((m) => m.name === "order").map((m) => m.args[0]), ["sort_order", "value"]);
});

test("particular: depois das terapias a solicitação é fechada direto (sem documentos)", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { r, last } = await run("awaiting_therapies", "2", {
    data: { is_private: true, guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-05", lead_patient_id: "pat-1" },
  });
  assert.equal(last.current_step, "awaiting_another_child");
  assert.match(r.replyMessage, /Tudo certo com \*Ana Souza\*.*outro filho\(a\)/s);
  const ins = fake.of("anamnesis_scheduling_requests", "insert")[0].payload;
  assert.equal(ins.is_private, true);
  assert.deepEqual(ins.desired_specialties, ["fonoaudiologia"]);
});

test("particular sem catálogo de terapias: a pergunta é pulada e a solicitação fecha no próprio passo do plano", async () => {
  resetFake();
  fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }], error: null });
  fake.when("specialties", "select", { data: [], error: null });
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { r, last } = await run("awaiting_plan", "particular", { data: { ...{ guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-05" }, lead_patient_id: "pat-1" } });
  assert.equal(last.current_step, "awaiting_another_child");
  assert.match(r.replyMessage, /outro filho\(a\)/);
});

test("convênio sem catálogo de terapias: pula direto para os documentos com o prefixo do plano", async () => {
  resetFake();
  fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }], error: null });
  fake.when("specialties", "select", { data: [], error: null });
  const { r, last } = await run("awaiting_plan", "unimed", { data: { guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-05" } });
  assert.equal(last.current_step, "awaiting_documents");
  assert.match(r.replyMessage, /^Perfeito, atendemos \*Unimed\*! 💙\n\nAgora os documentos de Ana Souza\./);
});

// ================================================================ documentos (etapa única)

const docData = (over: Record<string, unknown> = {}) => ({
  guardian_name: "Maria Silva",
  child_name: "Ana Souza",
  child_birth_date: "2018-03-05",
  is_private: false,
  docs_started_at: NOW_ISO,
  ...over,
});

test("documentos: primeiro arquivo é guardado como 'outro', pessoa lead criada, rascunho recebe os arquivos e a IA é agendada", async () => {
  mediaResult = okMedia(["leads/pat-1/a.jpg"], { documentIds: ["d1"] });
  const { r, last } = await run("awaiting_documents", "", { data: docData(), media: img("u1") });
  assert.equal(r.replyMessage, "Recebido! 📄 Pode mandar os outros arquivos por aqui. Quando terminar, responda *PRONTO*.");
  assert.equal(last.collected_data.docs_ack_sent, true);
  assert.equal(last.collected_data.lead_patient_id, "pat-1");
  assert.equal(last.current_step, "awaiting_documents");
  assert.equal(mediaCalls[0].kind, "outro");
  assert.deepEqual(mediaCalls[0].media, [{ url: "u1", contentType: "image/jpeg" }]);
  assert.deepEqual(mediaCalls[0].identity, {
    phone: PHONE,
    childName: "Ana Souza",
    childBirthDate: "2018-03-05",
    guardianName: "Maria Silva",
    guardianCpf: undefined,
    guardianEmail: undefined,
  });
  assert.deepEqual(draftFiles, [{ phone: PHONE, documentIds: ["d1"], patientId: "pat-1" }]);
  assert.deepEqual(afterLabels, ["enriquecer lead (anamnese)"]);
  assert.deepEqual(enriched, ["pat-1"]);
});

test("documentos: arquivos seguintes entram em silêncio (resposta vazia)", async () => {
  const { r } = await run("awaiting_documents", "", { data: docData({ docs_ack_sent: true }), media: img("u2") });
  assert.equal(r.handled, true);
  assert.equal(r.replyMessage, "");
});

test("documentos: nota de formato parcial acompanha a confirmação e sai sozinha nos arquivos seguintes", async () => {
  mediaResult = okMedia(["leads/pat-1/a.jpg"], { unsupported: 1 });
  const first = await run("awaiting_documents", "", { data: docData(), media: img("u1", "u2") });
  assert.equal(first.r.replyMessage, `Recebido! 📄 Pode mandar os outros arquivos por aqui. Quando terminar, responda *PRONTO*.${PARTIAL_UNSUPPORTED_NOTE}`);
  resetFake();
  const next = await run("awaiting_documents", "", { data: docData({ docs_ack_sent: true }), media: img("u1", "u2") });
  assert.equal(next.r.replyMessage, PARTIAL_UNSUPPORTED_NOTE.trim());
});

test("documentos: formato não suportado, conteúdo repetido e falha técnica não avançam nem gravam a etapa", async () => {
  mediaResult = okMedia([], { saved: 0, unsupported: 1 });
  const a = await run("awaiting_documents", "", { data: docData(), media: img("u1") });
  assert.equal(a.r.replyMessage, UNSUPPORTED_MEDIA_REPLY);
  assert.equal(a.writes.length, 0);
  resetFake();
  mediaResult = okMedia([], { saved: 0, contentDuplicates: 1 });
  assert.equal((await run("awaiting_documents", "", { data: docData(), media: img("u1") })).r.replyMessage, DUPLICATE_MEDIA_REPLY);
  resetFake();
  mediaResult = okMedia([], { saved: 0 });
  assert.equal((await run("awaiting_documents", "", { data: docData(), media: img("u1") })).r.replyMessage, RETRY_MEDIA_REPLY);
  assert.equal(draftFiles.length, 0);
  assert.equal(enriched.length, 0);
});

test("documentos: reentrega de arquivo já gravado em data (replay do Twilio) responde em silêncio e não muda de etapa", async () => {
  mediaResult = okMedia(["leads/pat-1/guia.pdf"]);
  const { r, writes } = await run("awaiting_documents", "", { data: docData({ guia_pdf_url: "storage://clinic-documents/leads/pat-1/guia.pdf" }), media: img("u1") });
  assert.deepEqual(r, { handled: true, replyMessage: "" });
  assert.equal(writes.length, 0);
});

test("documentos: só agenda a IA quando algo foi salvo/adotado; sem paciente não anexa ao rascunho", async () => {
  mediaResult = okMedia(["leads/x/a.jpg"], { patientId: null, saved: 0, duplicates: 1 });
  const { last } = await run("awaiting_documents", "", { data: docData(), media: img("u1") });
  assert.equal("lead_patient_id" in last.collected_data, false);
  assert.equal(draftFiles.length, 0);
  assert.equal(afterLabels.length, 0);
  resetFake();
  mediaResult = okMedia(["leads/x/a.jpg"], { saved: 0, duplicates: 1, adopted: 0 });
  await run("awaiting_documents", "", { data: docData(), media: img("u1") });
  assert.equal(afterLabels.length, 0);
  resetFake();
  mediaResult = okMedia(["old.jpg", "leads/x/a.jpg"], { saved: 0, duplicates: 1, adopted: 1 });
  await run("awaiting_documents", "", { data: docData(), media: img("u1") });
  assert.equal(afterLabels.length, 1);
});

test("documentos: PRONTO sem nenhum arquivo avisa e mantém a etapa", async () => {
  const { r, writes } = await run("awaiting_documents", "pronto", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.match(r.replyMessage, /^Ainda não recebi nenhum arquivo\. 📄/);
  assert.equal(writes.length, 0);
});

test("documentos: sem lead_patient_id não consulta documents (lista vazia)", async () => {
  await run("awaiting_documents", "pronto", { data: docData() });
  assert.equal(fake.of("documents").length, 0);
});

test("documentos: consulta os arquivos do lead no WhatsApp com 30 min de folga antes do início da etapa", async () => {
  await run("awaiting_documents", "oi", { data: docData({ lead_patient_id: "pat-1" }) });
  const q = fake.of("documents", "select")[0];
  assert.equal(q.selected, "storage_path, category, uploaded_at");
  assert.equal(fake.filterVal(q, "patient_id"), "pat-1");
  assert.equal(fake.filterVal(q, "source"), "whatsapp");
  assert.equal(fake.filterVal(q, "uploaded_at", "gte"), new Date(NOW_MS - 30 * 60 * 1000).toISOString());
  assert.deepEqual(q.modifiers.find((m) => m.name === "order")?.args, ["uploaded_at", { ascending: true }]);
});

function withDocs(rows: { storage_path: string; category: string | null }[]) {
  fake.when("documents", "select", (c: Call) => (c.selected === "storage_path, category, uploaded_at" ? { data: rows, error: null } : undefined));
}
function withCardOnFile(card: string | null) {
  fake.when("patient_insurance", "select", { data: card ? { card_number: card } : null, error: null });
}

test("documentos: PRONTO distribui arquivos pelos campos (laudo, guia, carteirinha, RG) e, com cartão no cadastro, fecha a solicitação", async () => {
  withDocs([
    { storage_path: "p/laudo.jpg", category: "laudo" },
    { storage_path: "p/guia.jpg", category: "autorizacao" },
    { storage_path: "p/c1.jpg", category: "carteirinha" },
    { storage_path: "p/c2.jpg", category: "carteirinha" },
    { storage_path: "p/rg.jpg", category: "documento_identidade" },
  ]);
  withCardOnFile("998877");
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { r, last } = await run("awaiting_documents", "PRONTO", { data: docData({ lead_patient_id: "pat-1", therapies: ["fonoaudiologia"] }) });
  const P = (p: string) => `storage://clinic-documents/${p}`;
  const ins = fake.of("anamnesis_scheduling_requests", "insert")[0].payload;
  assert.deepEqual(ins, {
    guardian_name: "Maria Silva",
    guardian_phone: PHONE,
    guardian_cpf: "",
    child_name: "Ana Souza",
    child_birth_date: "2018-03-05",
    laudo_pdf_url: P("p/laudo.jpg"),
    guia_pdf_url: P("p/guia.jpg"),
    carteirinha_frente_url: P("p/c1.jpg"),
    carteirinha_verso_url: P("p/c2.jpg"),
    card_number: "998877",
    is_private: false,
    desired_specialties: ["fonoaudiologia"],
    patient_id: "pat-1",
    status: "pendente_supervisor",
  });
  assert.equal(
    r.replyMessage,
    "Documentos recebidos! ✅\n\nTudo certo com *Ana Souza*! 🎉\n\nTem *outro filho(a)* para cadastrar também? Responda *SIM* ou *NÃO*.",
  );
  assert.equal(last.current_step, "awaiting_another_child");
  assert.equal(last.collected_data.request_id, "req-1");
  assert.equal(last.collected_data.has_laudo, true);
  assert.equal("rg_pending" in last.collected_data, false);
  assert.equal(last.collected_data.documento_identidade_url, P("p/rg.jpg"));
});

test("documentos: sem RG entre os arquivos marca rg_pending; sem laudo has_laudo=false", async () => {
  withDocs([{ storage_path: "p/c1.pdf", category: "carteirinha" }]);
  withCardOnFile("123456");
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { last } = await run("awaiting_documents", "pronto", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(last.collected_data.has_laudo, false);
  assert.equal(last.collected_data.rg_pending, true);
  assert.equal(last.collected_data.carteirinha_frente_url, "storage://clinic-documents/p/c1.pdf");
  // PDF único cobre frente e verso
  assert.equal(last.collected_data.carteirinha_verso_url, "storage://clinic-documents/p/c1.pdf");
});

test("documentos: PRONTO sem número do cartão no cadastro pergunta o número e guarda a etapa", async () => {
  withDocs([{ storage_path: "p/laudo.jpg", category: "laudo" }]);
  withCardOnFile(null);
  const { r, last } = await run("awaiting_documents", "pronto", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(r.replyMessage, "Documentos recebidos! ✅\n\nNão consegui ler o número na carteirinha. Digite o *número do cartão* do plano:");
  assert.equal(last.current_step, "awaiting_card_number");
  assert.equal(fake.of("anamnesis_scheduling_requests").length, 0);
  const q = fake.of("patient_insurance", "select")[0];
  assert.equal(fake.filterVal(q, "patient_id"), "pat-1");
  assert.deepEqual(q.filters.find((f) => f.op === "not")?.val, ["is", null]);
  assert.equal(q.filters.find((f) => f.op === "not")?.col, "card_number");
});

test("documentos: número do cartão já em data dispensa a consulta ao cadastro", async () => {
  withDocs([{ storage_path: "p/laudo.jpg", category: "laudo" }]);
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  await run("awaiting_documents", "pronto", { data: docData({ lead_patient_id: "pat-1", card_number: "555555" }) });
  assert.equal(fake.of("patient_insurance").length, 0);
  assert.equal(fake.of("anamnesis_scheduling_requests", "insert")[0].payload.card_number, "555555");
});

for (const body of ["pronto", "feito", "era isso", "já enviei tudo", "terminei", "ja mandei tudo obrigada"]) {
  test(`documentos: '${body}' fecha a etapa`, async () => {
    withDocs([{ storage_path: "p/x.jpg", category: "laudo" }]);
    withCardOnFile(null);
    const { last } = await run("awaiting_documents", body, { data: docData({ lead_patient_id: "pat-1" }) });
    assert.equal(last.current_step, "awaiting_card_number");
  });
}

test("documentos: 'não tenho' COM arquivos também fecha a etapa", async () => {
  withDocs([{ storage_path: "p/x.jpg", category: "laudo" }]);
  withCardOnFile(null);
  const { last } = await run("awaiting_documents", "não tenho", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(last.current_step, "awaiting_card_number");
});

test("documentos: 'não tenho' SEM arquivos guarda rascunho, zera a sessão e explica que o laudo é necessário", async () => {
  const { r, sessionUpdates } = await run("awaiting_documents", "não tenho", { data: docData() });
  assert.match(r.replyMessage, /^Entendido! 💙 Pelo plano, precisamos do \*laudo\* ou \*pedido médico\* \(com CID\)/);
  assert.match(r.replyMessage, /responder \*AGENDAR\*/);
  assert.equal(drafts[0].step, "awaiting_documents");
  assert.equal(drafts[0].data.has_laudo, false);
  assert.deepEqual(sessionUpdates[0].payload, { current_step: "idle", collected_data: {}, updated_at: NOW_ISO });
});

test("documentos: texto qualquer lembra o que enviar (muda se já há arquivos)", async () => {
  const a = await run("awaiting_documents", "oi", { data: docData() });
  assert.match(a.r.replyMessage, /^Envie a foto ou PDF do \*laudo\*, da \*carteirinha\* e do \*RG ou CNH\*\./);
  assert.equal(a.writes.length, 0);
  resetFake();
  withDocs([{ storage_path: "p/x.jpg", category: "laudo" }]);
  const b = await run("awaiting_documents", "oi", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(b.r.replyMessage, "Pode mandar os outros arquivos ou, se já enviou tudo, responda *PRONTO*. 📄");
});

// ================================================================ finalização

test("finalizar (particular): cria o lead se faltar, lê o CPF do responsável e grava a solicitação", async () => {
  fake.when("guardians", "select", { data: { cpf: "12345678909" }, error: null });
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  leadUpsertResult = { patientId: "pat-99" };
  const { r, last } = await run("awaiting_therapies", "não sei", { data: docData({ is_private: true }) });
  assert.deepEqual(leadUpserts, [
    { phone: PHONE, childName: "Ana Souza", childBirthDate: "2018-03-05", guardianName: "Maria Silva", guardianCpf: undefined, guardianEmail: undefined },
  ]);
  const ins = fake.of("anamnesis_scheduling_requests", "insert")[0].payload;
  assert.equal(ins.patient_id, "pat-99");
  assert.equal(ins.guardian_cpf, "12345678909");
  assert.equal(ins.desired_specialties, null);
  assert.equal(ins.is_private, true);
  assert.equal(fake.filterVal(fake.of("guardians", "select")[0], "patient_id"), "pat-99");
  assert.equal(last.collected_data.lead_patient_id, "pat-99");
  assert.equal(last.collected_data.guardian_cpf, "12345678909");
  assert.equal(last.collected_data.request_id, "req-1");
  assert.equal(
    r.replyMessage,
    "Tudo certo com *Ana Souza*! 🎉\n\nTem *outro filho(a)* para cadastrar também? Responda *SIM* ou *NÃO*.",
  );
});

test("finalizar: lead não criado (dados insuficientes) segue com patient_id nulo e sem consultar guardians", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  leadUpsertResult = null;
  await run("awaiting_therapies", "não sei", { data: docData({ is_private: true }) });
  assert.equal(fake.of("anamnesis_scheduling_requests", "insert")[0].payload.patient_id, null);
  assert.equal(fake.of("guardians").length, 0);
});

test("finalizar: is_private diferente de true grava false; CPF já em data não consulta guardians", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  await run("awaiting_card_number", "ABC 12345", { data: docData({ lead_patient_id: "pat-1", is_private: undefined, guardian_cpf: "111" }) });
  const ins = fake.of("anamnesis_scheduling_requests", "insert")[0].payload;
  assert.equal(ins.is_private, false);
  assert.equal(ins.guardian_cpf, "111");
  assert.equal(fake.of("guardians").length, 0);
});

test("finalizar: erro ao inserir a solicitação guarda o rascunho, zera a sessão e avisa que a equipe entra em contato", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: null, error: { message: "violação" } });
  const { v, errs } = await silence(() => run("awaiting_card_number", "ABC123456", { data: docData({ lead_patient_id: "pat-1" }) }));
  assert.equal(v.r.handled, true);
  assert.match(v.r.replyMessage, /^Recebemos os seus documentos e informações! 💙 Tivemos um contratempo/);
  assert.match(v.r.replyMessage, /entrará em contato em breve/);
  assert.equal(drafts.at(-1)?.step, "pending_supervisor");
  assert.equal(drafts.at(-1)?.data.card_number, "ABC123456");
  assert.deepEqual(v.sessionUpdates.at(-1)?.payload, { current_step: "idle", collected_data: {}, updated_at: NOW_ISO });
  assert.equal(errs.length, 1);
  assert.equal(fake.of("chatbot_sessions", "update").length, 1);
});

// ================================================================ número do cartão

test("cartão: menos de 6 caracteres alfanuméricos é recusado sem gravar", async () => {
  const { r, writes } = await run("awaiting_card_number", "12-3 4", { data: docData() });
  assert.equal(r.replyMessage, "Não consegui identificar o número. Digite o *número do cartão* do plano, exatamente como está impresso:");
  assert.equal(writes.length, 0);
});

test("cartão: limite — 5 caracteres alfanuméricos recusa, 6 aceita", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const five = await run("awaiting_card_number", "AB-123", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.match(five.r.replyMessage, /^Não consegui identificar o número/);
  resetFake();
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const six = await run("awaiting_card_number", "AB-1234", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(six.last.collected_data.card_number, "AB1234");
});

test("cartão: guarda só letras e números e fecha a solicitação", async () => {
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { last } = await run("awaiting_card_number", "0 123 456789 00-1", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(last.collected_data.card_number, "0123456789001");
  assert.equal(last.current_step, "awaiting_another_child");
});

// ================================================================ etapas individuais (sessões antigas)

test("laudo: arquivo guarda o ponteiro, marca has_laudo e pede a carteirinha", async () => {
  mediaResult = okMedia(["leads/pat-1/laudo.pdf"]);
  const { r, last } = await run("awaiting_laudo", "", { data: docData(), media: img("u1") });
  assert.equal(mediaCalls[0].kind, "laudo");
  assert.equal(last.collected_data.laudo_pdf_url, "storage://clinic-documents/leads/pat-1/laudo.pdf");
  assert.equal(last.collected_data.has_laudo, true);
  assert.equal(last.current_step, "awaiting_carteirinha");
  assert.match(r.replyMessage, /^Laudo recebido! ✅\n\nAgora envie a \*carteirinha do plano\*/);
});

test("laudo: arquivo com falha de leitura devolve o aviso e mantém a etapa", async () => {
  mediaResult = okMedia([], { saved: 0 });
  const { r, writes } = await run("awaiting_laudo", "", { data: docData(), media: img("u1") });
  assert.equal(r.replyMessage, RETRY_MEDIA_REPLY);
  assert.equal(writes.length, 0);
});

test("laudo: 'não tenho' guarda rascunho (has_laudo=false), zera sessão e orienta", async () => {
  const { r, sessionUpdates } = await run("awaiting_laudo", "não tenho", { data: docData() });
  assert.match(r.replyMessage, /^Entendido! 💙 Pelo plano, precisamos do \*laudo\*/);
  assert.equal(drafts[0].data.has_laudo, false);
  assert.equal(sessionUpdates[0].payload.current_step, "idle");
});

test("laudo: 'sim' pede o arquivo; outro texto repete o pedido", async () => {
  const a = await run("awaiting_laudo", "sim", { data: docData() });
  assert.equal(a.r.replyMessage, "Ótimo! 📄 Envie a foto ou PDF do *laudo* por aqui.");
  resetFake();
  const b = await run("awaiting_laudo", "blá", { data: docData() });
  assert.equal(b.r.replyMessage, "Para seguir, envie a *foto ou PDF do laudo* (ou responda *NÃO TENHO*).");
  assert.equal(b.writes.length, 0);
});

test("etapas legadas do laudo (has_laudo e laudo_pdf) caem no tratamento do laudo", async () => {
  for (const step of ["awaiting_has_laudo", "awaiting_laudo_pdf"]) {
    resetFake();
    const { r } = await run(step, "sim", { data: docData() });
    assert.match(r.replyMessage, /^Ótimo! 📄/);
  }
});

test("carteirinha: sem arquivo pede a foto sem gravar", async () => {
  const { r, writes } = await run("awaiting_carteirinha", "oi", { data: docData() });
  assert.equal(r.replyMessage, "Envie a foto da *carteirinha do plano* (frente e verso) ou um PDF com as duas páginas.");
  assert.equal(writes.length, 0);
});

test("carteirinha: uma foto só pede o verso e guarda a frente", async () => {
  mediaResult = okMedia(["leads/pat-1/frente.jpg"]);
  const { r, last } = await run("awaiting_carteirinha", "", { data: docData(), media: img("u1") });
  assert.equal(mediaCalls[0].kind, "carteirinha");
  assert.equal(last.current_step, "awaiting_carteirinha_verso");
  assert.equal(last.collected_data.carteirinha_frente_url, "storage://clinic-documents/leads/pat-1/frente.jpg");
  assert.equal("carteirinha_verso_url" in last.collected_data, false);
  assert.equal(r.replyMessage, "Frente recebida! ✅ Agora envie o *verso* da carteirinha.");
});

test("carteirinha: duas fotos (ou um PDF) já cobrem frente e verso e a conversa pede o RG/CNH", async () => {
  mediaResult = okMedia(["leads/p/f.jpg", "leads/p/v.jpg"]);
  const a = await run("awaiting_carteirinha", "", { data: docData(), media: img("u1", "u2") });
  assert.equal(a.last.current_step, "awaiting_documento_identidade");
  assert.equal(a.last.collected_data.carteirinha_verso_url, "storage://clinic-documents/leads/p/v.jpg");
  assert.equal(a.last.collected_data.rg_requested_at, NOW_ISO);
  assert.equal(a.r.replyMessage, "Carteirinha recebida! ✅\n\nPor último, envie uma foto do *RG ou CNH do responsável*. 📄");
  resetFake();
  mediaResult = okMedia(["leads/p/cart.pdf"]);
  const b = await run("awaiting_carteirinha", "", { data: docData(), media: img("u1") });
  assert.equal(b.last.collected_data.carteirinha_verso_url, b.last.collected_data.carteirinha_frente_url);
  assert.equal(b.last.current_step, "awaiting_documento_identidade");
});

test("carteirinha: quem parou na etapa antiga da guia ainda pode mandá-la (vira guia e volta a pedir a carteirinha)", async () => {
  mediaResult = okMedia(["leads/p/guia.pdf"]);
  const { r, last } = await run("awaiting_guia_pdf", "", { data: docData(), media: img("u1") });
  assert.equal(mediaCalls[0].kind, "guia");
  assert.equal(last.collected_data.guia_pdf_url, "storage://clinic-documents/leads/p/guia.pdf");
  assert.equal(last.current_step, "awaiting_carteirinha");
  assert.match(r.replyMessage, /^Guia recebida! ✅\n\nAgora envie a \*carteirinha do plano\*/);
});

test("carteirinha: etapas legadas has_guia/carteirinha_frente pedem a carteirinha", async () => {
  for (const step of ["awaiting_has_guia", "awaiting_carteirinha_frente"]) {
    resetFake();
    const { r } = await run(step, "oi", { data: docData() });
    assert.match(r.replyMessage, /^Envie a foto da \*carteirinha do plano\*/);
  }
});

test("verso: 'não tenho' segue só com a frente e pede o RG; outro texto repete o pedido", async () => {
  const a = await run("awaiting_carteirinha_verso", "não tenho", { data: docData() });
  assert.equal(a.last.current_step, "awaiting_documento_identidade");
  assert.match(a.r.replyMessage, /^Tudo bem, seguimos só com a frente\. 👍\n\nPor último/);
  resetFake();
  const b = await run("awaiting_carteirinha_verso", "hum", { data: docData() });
  assert.equal(b.r.replyMessage, "Envie a foto do *verso* da carteirinha (ou responda *NÃO TENHO*).");
  assert.equal(b.writes.length, 0);
});

test("verso: foto guarda o verso e pede o RG", async () => {
  mediaResult = okMedia(["leads/p/verso.jpg"]);
  const { r, last } = await run("awaiting_carteirinha_verso", "", { data: docData(), media: img("u1") });
  assert.equal(last.collected_data.carteirinha_verso_url, "storage://clinic-documents/leads/p/verso.jpg");
  assert.match(r.replyMessage, /^Verso recebido! ✅\n\nPor último/);
});

// ---------------------------------------------------------------- RG/CNH

test("RG: foto guarda o documento e fecha pelo cartão (pergunta o número se não achar)", async () => {
  mediaResult = okMedia(["leads/p/rg.jpg"]);
  withCardOnFile(null);
  const { r, last } = await run("awaiting_documento_identidade", "", { data: docData({ lead_patient_id: "pat-1" }), media: img("u1") });
  assert.equal(mediaCalls[0].kind, "documento_identidade");
  assert.equal(last.collected_data.documento_identidade_url, "storage://clinic-documents/leads/p/rg.jpg");
  assert.equal(last.current_step, "awaiting_card_number");
  assert.match(r.replyMessage, /^Documento recebido! ✅\n\nNão consegui ler o número/);
});

test("RG: sem foto, aproveita documento do lead que chegou por fora (ainda não reivindicado)", async () => {
  fake.when("documents", "select", (c: Call) =>
    c.selected === "storage_path, uploaded_at"
      ? { data: [{ storage_path: "p/carteirinha.jpg" }, { storage_path: "p/rg.jpg" }], error: null }
      : undefined,
  );
  withCardOnFile("112233");
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-1" }, error: null });
  const { r, last } = await run("awaiting_documento_identidade", "oi", {
    data: docData({ lead_patient_id: "pat-1", carteirinha_frente_url: "storage://clinic-documents/p/carteirinha.jpg", rg_requested_at: NOW_ISO }),
  });
  assert.equal(last.collected_data.documento_identidade_url, "storage://clinic-documents/p/rg.jpg");
  assert.match(r.replyMessage, /^Já recebemos o seu documento\. ✅\n\nTudo certo com/);
  const q = fake.of("documents", "select")[0];
  assert.equal(fake.filterVal(q, "uploaded_at", "gte"), NOW_ISO);
  assert.equal(fake.filterVal(q, "source"), "whatsapp");
});

test("RG: documento já reivindicado em outro campo não é reaproveitado; primeira resposta em texto pede a foto e conta a tentativa", async () => {
  fake.when("documents", "select", (c: Call) => (c.selected === "storage_path, uploaded_at" ? { data: [{ storage_path: "p/laudo.jpg" }], error: null } : undefined));
  const { r, last } = await run("awaiting_documento_identidade", "oi", { data: docData({ lead_patient_id: "pat-1", laudo_pdf_url: "storage://clinic-documents/p/laudo.jpg" }) });
  assert.equal(last.collected_data.rg_text_replies, 1);
  assert.equal(last.current_step, "awaiting_documento_identidade");
  assert.equal(r.replyMessage, "Preciso de uma *foto* do RG ou CNH do responsável. Se não estiver com ele agora, responda *ENVIO DEPOIS*.");
});

test("RG: sem lead_patient_id não consulta documents", async () => {
  await run("awaiting_documento_identidade", "oi", { data: docData() });
  assert.equal(fake.of("documents").length, 0);
});

test("RG: 'envio depois' (ou a segunda resposta em texto) segue sem o RG e marca rg_pending", async () => {
  withCardOnFile(null);
  const a = await run("awaiting_documento_identidade", "envio depois", { data: docData({ lead_patient_id: "pat-1", rg_text_replies: 1 }) });
  assert.equal(a.last.collected_data.rg_pending, true);
  assert.equal("rg_text_replies" in a.last.collected_data, false);
  assert.match(a.r.replyMessage, /^Sem problema — a recepção pede o documento depois\. 👍/);
  resetFake();
  withCardOnFile(null);
  const b = await run("awaiting_documento_identidade", "não sei onde está", { data: docData({ lead_patient_id: "pat-1", rg_text_replies: 1 }) });
  assert.equal(b.last.collected_data.rg_pending, true);
  assert.equal(b.last.current_step, "awaiting_card_number");
});

test("RG: 'não tenho' logo na primeira vez já segue sem o documento", async () => {
  withCardOnFile(null);
  const { last } = await run("awaiting_documento_identidade", "não tenho", { data: docData({ lead_patient_id: "pat-1" }) });
  assert.equal(last.collected_data.rg_pending, true);
});

// ================================================================ pending_supervisor / escolha de horário

test("pending_supervisor: AGENDAR, SIM/NÃO ou mensagem curta sem pergunta recebem o status", async () => {
  for (const body of ["agendar", "quero agendar", "sim", "não", "ok", "obrigada", "tudo bem"]) {
    resetFake();
    const { r, writes } = await run("pending_supervisor", body);
    assert.equal(r.replyMessage, "Sua solicitação está em análise pela supervisão. 💙 Assim que for validada, enviamos os horários por aqui. Se tiver alguma dúvida, é só escrever.", body);
    assert.equal(writes.length, 0);
  }
});

test("pending_supervisor: perguntas, mensagens longas e mídia seguem para o FAQ (não tratado)", async () => {
  for (const body of ["quando sai?", "quanto tempo demora a autorização do plano", "como faço?"]) {
    resetFake();
    assert.deepEqual((await run("pending_supervisor", body)).r, NOT_HANDLED, body);
  }
  resetFake();
  assert.deepEqual((await run("pending_supervisor", "foto", { media: img("u1") })).r, NOT_HANDLED);
});

test("PINADO: pergunta curta SEM '?' (até 3 palavras) recebe o status em vez de ir ao FAQ", async () => {
  const { r } = await run("pending_supervisor", "qual horario");
  assert.match(r.replyMessage, /^Sua solicitação está em análise/);
});

test("pending_supervisor: reconhecimento de 'agendar' vence a regra do '?'", async () => {
  const { r } = await run("pending_supervisor", "posso agendar?");
  assert.match(r.replyMessage, /^Sua solicitação está em análise/);
});

const SLOT = { index: 1, label: "seg 10h", starts_at: "2026-11-16T13:00:00.000Z", ends_at: "2026-11-16T13:50:00.000Z", therapist_id: "t1", room_id: "r1" };

test("horário: número inválido ou inexistente pede de novo sem chamar a RPC", async () => {
  for (const body of ["5", "abc", "0", ""]) {
    resetFake();
    const { r } = await run("awaiting_slot_selection", body, { data: { available_slots: [SLOT] } });
    assert.equal(r.replyMessage, "Opção inválida. Digite apenas o *número* do horário desejado (ex: 1, 2...).", body);
  }
  assert.equal(fake.rpcCalls.length, 0);
});

test("horário: sem horários oferecidos na sessão toda escolha é inválida", async () => {
  const { r } = await run("awaiting_slot_selection", "1", { data: {} });
  assert.match(r.replyMessage, /^Opção inválida/);
});

test("horário: reserva via RPC atômica com os dados da solicitação, sessão vira 'completed' e vem a confirmação", async () => {
  fake.whenRpc("book_anamnesis_slot_atomic", { data: { success: true }, error: null });
  const { r, last } = await run("awaiting_slot_selection", " 1 ", { data: { available_slots: [SLOT], request_id: "req-1", child_name: "Ana Souza" } });
  assert.deepEqual(fake.rpcCalls, [
    {
      name: "book_anamnesis_slot_atomic",
      args: {
        p_request_id: "req-1",
        p_therapist_id: "t1",
        p_room_id: "r1",
        p_starts_at: SLOT.starts_at,
        p_ends_at: SLOT.ends_at,
        p_discipline: "Avaliação Multifuncional / Anamnese",
      },
    },
  ]);
  assert.deepEqual(last, { current_step: "completed", collected_data: { completed_at: NOW_ISO }, updated_at: NOW_ISO });
  assert.match(r.replyMessage, /^✅ \*AGENDAMENTO CONFIRMADO!\*/);
  assert.match(r.replyMessage, /\*Paciente:\* Ana Souza/);
  assert.match(r.replyMessage, /segunda-feira, 16 de novembro de 2026/);
  assert.match(r.replyMessage, /10:00/);
  assert.match(r.replyMessage, /Sala de Anamnese/);
});

test("horário: RPC recusando ou com erro devolve o motivo e NÃO muda a sessão", async () => {
  fake.whenRpc("book_anamnesis_slot_atomic", { data: { success: false, error: "Horário indisponível." }, error: null });
  const a = await run("awaiting_slot_selection", "1", { data: { available_slots: [SLOT], request_id: "req-1" } });
  assert.equal(a.r.replyMessage, "⚠️ Horário indisponível.\n\nPor favor, escolha outro número de horário disponível.");
  assert.equal(a.writes.length, 0);
  resetFake();
  fake.whenRpc("book_anamnesis_slot_atomic", { data: null, error: { message: "timeout" } });
  assert.match((await run("awaiting_slot_selection", "1", { data: { available_slots: [SLOT] } })).r.replyMessage, /^⚠️ timeout/);
  resetFake();
  assert.match((await run("awaiting_slot_selection", "1", { data: { available_slots: [SLOT] } })).r.replyMessage, /^⚠️ Erro ao efetuar reserva\./);
});

// ================================================================ fluxo completo

test("fluxo completo particular: AGENDAR até pending_supervisor, com o que cada etapa grava", async () => {
  const { processAnamnesisChatbotStep } = await load();
  const st = statefulSession(fake, { phone_number: PHONE, current_step: "idle", collected_data: {}, flow: null, lead_id: null });
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-9" }, error: null });
  const say = (body: string) => processAnamnesisChatbotStep({ from: PHONE, body });
  const steps: string[] = [];
  for (const msg of ["agendar", "particular", "Maria da Silva", "Ana Souza Lima", "15/03/2018", "2"]) {
    await say(msg);
    steps.push(st.row!.current_step);
  }
  assert.deepEqual(steps, [
    "awaiting_plan",
    "awaiting_guardian_name",
    "awaiting_child_name",
    "awaiting_child_birth_date",
    "awaiting_therapies",
    "awaiting_another_child",
  ]);
  const d = st.row!.collected_data;
  assert.equal(d.child_birth_date, "2018-03-15");
  assert.equal(d.is_private, true);
  assert.deepEqual(d.therapies, ["fonoaudiologia"]);
  assert.equal(d.request_id, "req-9");
  assert.equal(drafts.length >= 5, true);
});

test("fluxo completo convênio: planos, documentos, PRONTO, número do cartão e fila do supervisor", async () => {
  const { processAnamnesisChatbotStep } = await load();
  const st = statefulSession(fake, { phone_number: PHONE, current_step: "awaiting_plan", collected_data: docData({ docs_started_at: undefined }), flow: null, lead_id: null });
  fake.when("anamnesis_scheduling_requests", "insert", { data: { id: "req-9" }, error: null });
  withDocs([
    { storage_path: "p/laudo.jpg", category: "laudo" },
    { storage_path: "p/c.pdf", category: "carteirinha" },
  ]);
  withCardOnFile(null);
  mediaResult = okMedia(["p/laudo.jpg"]);
  const say = (body: string, media?: { url: string; contentType?: string }[]) => processAnamnesisChatbotStep({ from: PHONE, body, media });
  await say("Unimed");
  assert.equal(st.row!.current_step, "awaiting_therapies");
  await say("1");
  assert.equal(st.row!.current_step, "awaiting_documents");
  await say("", img("u1"));
  await say("", img("u2"));
  assert.equal(st.row!.collected_data.docs_ack_sent, true);
  await say("pronto");
  assert.equal(st.row!.current_step, "awaiting_card_number");
  const r = await say("123456789");
  assert.equal(st.row!.current_step, "awaiting_another_child");
  assert.match(r.replyMessage, /outro filho\(a\)/);
  const fim = await say("não");
  assert.equal(st.row!.current_step, "pending_supervisor");
  assert.match(fim.replyMessage, /A supervisão vai conferir/);
  assert.equal(fake.of("anamnesis_scheduling_requests", "insert").length, 1);
});


// ================================================================ irmãos (awaiting_another_child)

test("outro filho: NÃO encerra (pending_supervisor) e a mensagem final sai", async () => {
  const { r, last } = await run("awaiting_another_child", "não", { data: { is_private: true, request_id: "req-1", child_name: "Ana" } });
  assert.equal(last.current_step, "pending_supervisor");
  assert.match(r.replyMessage, /pedido de avaliação \*particular\*/);
});

test("outro filho: SIM volta ao nome da criança, herda responsável e plano e zera o resto", async () => {
  const { r, last } = await run("awaiting_another_child", "sim", {
    data: { guardian_name: "Maria Silva", is_private: false, insurer_id: "i1", insurer_name: "Unimed", child_name: "Ana", lead_patient_id: "pat-1", request_id: "req-1", laudo_pdf_url: "x" },
  });
  assert.equal(last.current_step, "awaiting_child_name");
  assert.match(r.replyMessage, /nome completo da criança/);
  assert.deepEqual(last.collected_data, {
    guardian_name: "Maria Silva",
    is_private: false,
    insurer_id: "i1",
    insurer_name: "Unimed",
    sibling_index: 1,
    sibling_request_ids: ["req-1"],
  });
});

test("outro filho: resposta que não é sim/não repete a pergunta sem mudar de etapa", async () => {
  const { r, sessionUpdates } = await run("awaiting_another_child", "talvez", { data: { request_id: "req-1" } });
  assert.match(r.replyMessage, /Responda \*SIM\* ou \*NÃO\*/);
  assert.equal(sessionUpdates.length, 0);
});

// ================================================================ plano antes dos nomes (29/12/2026)

const withIasep = () => fake.when("insurers", "select", { data: [{ id: "p1", name: "IASEP" }, { id: "p2", name: "PROASA" }], error: null });

test("plano primeiro: escolher PROASA pelo número só então pede o nome do responsável", async () => {
  withIasep();
  const { r, last } = await run("awaiting_plan", "2", { data: { started_at: NOW_ISO }, conversationId: "conv-1" });
  assert.equal(last.current_step, "awaiting_guardian_name");
  assert.equal(last.collected_data.insurer_id, "p2");
  assert.match(r.replyMessage, /^Perfeito, atendemos \*PROASA\*! 💙\n\nPara pedir a autorização da guia[^]*nome completo\* \(responsável\)/);
});

test("plano primeiro: nome de pessoa não passa como resposta da etapa do plano", async () => {
  withIasep();
  const { r, last } = await run("awaiting_plan", "Maria Clara Souza da Silva");
  assert.notEqual(last?.current_step, "awaiting_guardian_name");
  assert.doesNotMatch(r.replyMessage, /nome completo/);
});

test("plano primeiro: IASEP com a agenda fechada recebe o aviso da lista de espera e sai da coleta", async () => {
  for (const body of ["1", "iasep"]) {
    resetFake();
    withIasep();
    const { r, last } = await run("awaiting_plan", body, { conversationId: "conv-1" });
    assert.equal(r.intent, "aviso_agenda_iasep");
    assert.match(r.replyMessage, /lista de espera/);
    assert.equal(last.current_step, "idle");
    assert.equal(fake.of("twilio_conversations", "update")[0].payload.insurer_id, "p1");
  }
});

test("plano primeiro: depois da retomada (04/01/2027) o IASEP segue a coleta normal", async () => {
  mock.timers.setTime(Date.parse("2027-01-04T12:00:00Z"));
  withIasep();
  const { r, last } = await run("awaiting_plan", "1");
  assert.equal(r.intent, undefined);
  assert.equal(last.current_step, "awaiting_guardian_name");
});

test("plano primeiro: 'Outro plano' pergunta o nome sem mudar de etapa", async () => {
  const { r, writes } = await run("awaiting_plan", "3");
  assert.match(r.replyMessage, /nome do plano/);
  assert.equal(writes.length, 0);
});

test("plano primeiro: sem plano abre o menu Particular e encerra a coleta", async () => {
  for (const body of ["4", "não tenho plano"]) {
    resetFake();
    menuCalls = [];
    const { r, last } = await run("awaiting_plan", body, { conversationId: "conv-7" });
    assert.deepEqual(r, { handled: true, replyMessage: "MENU PARTICULAR", intent: "menu_particular" }, body);
    assert.deepEqual(menuCalls, [{ phone: PHONE, conversationId: "conv-7" }]);
    assert.equal(last.current_step, "idle");
  }
});

test("plano primeiro: paciente com plano no cadastro só confirma", async () => {
  withIasep();
  fake.when("twilio_conversations", "select", { data: { insurer_id: null, patient_id: "pat-1" }, error: null });
  fake.when("patient_insurance", "select", { data: { insurer_id: "p2" }, error: null });
  const { startAnamnesisFlow } = await load();
  assert.match(await startAnamnesisFlow(PHONE, "conv-1"), /^Vi que o atendimento é pelo plano \*PROASA\*\. Confirma\? Responda \*SIM\*/);
});
