// Caracterização de lib/twilio-intake-bot.ts (acolhimento de plano de saúde por WhatsApp).
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, statefulSession, twilioModuleMock, type Call } from "./helpers/bots-anamnese-fake-supabase.ts";
import { DUPLICATE_MEDIA_REPLY } from "../lib/whatsapp-media-pure.ts";

const NOW_ISO = "2026-11-09T14:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const PHONE = "+5511999990000";
const LEAD = "lead-1";

const fake = createFakeSupabase();
let sent: any[] = [];
let sendResult: any = { success: true, messageId: "SM9" };
let downloads: Record<string, any> = {};
let extractions: string[] = [];
let convCreated: any[] = [];
let convCreateThrows = false;

async function load() {
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fake.client } });
  mock.module("@/lib/twilio", {
    namedExports: {
      ...twilioModuleMock(),
      findOrCreateConversation: async (p: unknown) => {
        convCreated.push(p);
        if (convCreateThrows) throw new Error("sem conversa");
        return { id: "conv-new" };
      },
    },
  });
  mock.module("@/lib/whatsapp", {
    namedExports: {
      sendWhatsApp: async (o: unknown) => {
        sent.push(o);
        return sendResult;
      },
    },
  });
  mock.module("@/lib/registration-drafts-ingest", {
    namedExports: {
      downloadTwilioMedia: async (url: string) => downloads[url] ?? null,
      ALLOWED_MIME_TYPES: new Set(["image/jpeg", "image/png", "application/pdf"]),
      extensionFor: (mime: string) => (mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg"),
      MAX_FILE_BYTES: 1000,
    },
  });
  mock.module("@/lib/laudo-extraction", { namedExports: { runLaudoExtraction: async (id: string) => void extractions.push(id) } });
  return import("@/lib/twilio-intake-bot");
}

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  fake.reset();
  sent = [];
  sendResult = { success: true, messageId: "SM9" };
  downloads = {};
  extractions = [];
  convCreated = [];
  convCreateThrows = false;
  delete process.env.TWILIO_INTAKE_TEMPLATE_CONTENT_SID;
});
afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

const file = (sha: string, over: Record<string, unknown> = {}) => ({
  mime: "image/jpeg",
  buffer: new Uint8Array(10),
  sha256: sha,
  ...over,
});

/** Programa `insurance_intake_lead_files`: hashes já guardados e contagem. */
function leadFiles(hashes: string[], count = hashes.length) {
  fake.when("insurance_intake_lead_files", "select", (c: Call) => (c.head ? { count, error: null } : { data: hashes.map((h) => ({ content_sha256: h })), error: null }));
}

function silence<T>(fn: () => Promise<T>) {
  const orig = console.error;
  const errs: unknown[][] = [];
  console.error = (...a: unknown[]) => void errs.push(a);
  return fn().finally(() => (console.error = orig)).then((v) => ({ v, errs }));
}

const nonSelect = () => fake.calls.filter((c) => c.op !== "select");

// ---------------------------------------------------------------- startIntakeConversation

const leadRow = (over: Record<string, unknown> = {}) => ({
  id: LEAD,
  patient_id: "p1",
  guardian_id: "g1",
  conversation_id: "conv-1",
  phone_e164: PHONE,
  patient_full_name: "Ana Souza",
  insurer_id: "i1",
  insurers: { name: "Unimed" },
  ...over,
});

test("start: lead inexistente ou sem paciente/telefone => erro e nada enviado", async () => {
  const { startIntakeConversation } = await load();
  const r1 = await startIntakeConversation(LEAD);
  assert.deepEqual(r1, { success: false, error: "Lead sem paciente ou telefone válido." });
  fake.when("insurance_intake_leads", "select", { data: leadRow({ phone_e164: null }), error: null });
  assert.equal((await startIntakeConversation(LEAD)).success, false);
  assert.equal(sent.length, 0);
});

test("start: telefone em outro atendimento automático => recusa, sem enviar e sem gravar sessão", async () => {
  const { startIntakeConversation } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  fake.when("chatbot_sessions", "select", { data: { current_step: "awaiting_plan", flow: null }, error: null });
  const r = await startIntakeConversation(LEAD);
  assert.deepEqual(r, { success: false, error: "Este telefone já está em outro atendimento automático — tente novamente mais tarde." });
  assert.equal(sent.length, 0);
  assert.equal(nonSelect().length, 0);
});

test("start: flow de outro bot com etapa 'intake_' falsa não libera (flow precisa ser intake)", async () => {
  const { startIntakeConversation } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  fake.when("chatbot_sessions", "select", { data: { current_step: "intake_awaiting_slot", flow: "eval_offer" }, error: null });
  assert.equal((await startIntakeConversation(LEAD)).success, false);
});

for (const [label, session] of [
  ["sem sessão", null],
  ["idle", { current_step: "idle", flow: null }],
  ["completed", { current_step: "completed", flow: null }],
  ["intake em andamento (reenvio)", { current_step: "intake_pending_supervisor", flow: "intake" }],
] as const) {
  test(`start: sessão livre (${label}) permite iniciar`, async () => {
    const { startIntakeConversation } = await load();
    fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
    fake.when("chatbot_sessions", "select", { data: session, error: null });
    assert.deepEqual(await startIntakeConversation(LEAD), { success: true });
  });
}

test("start: envia a mensagem de boas-vindas com convênio e criança, registra no chat e abre a sessão intake", async () => {
  const { startIntakeConversation } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  await startIntakeConversation(LEAD);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, PHONE);
  assert.match(sent[0].message, /Recebemos do \*Unimed\* o encaminhamento de \*Ana Souza\*/);
  assert.match(sent[0].message, /responda \*PRONTO\*/);
  assert.equal(sent[0].contentSid, undefined);

  const msg = fake.of("messages", "insert")[0];
  assert.equal(msg.payload.conversation_id, "conv-1");
  assert.equal(msg.payload.sender_type, "bot");
  assert.equal(msg.payload.delivery_status, "sent");
  assert.equal(msg.payload.twilio_sid, "SM9");
  assert.equal(fake.of("twilio_conversations", "update")[0].payload.last_message_preview.startsWith("Olá! 💙 Boas-vindas"), true);

  const up = fake.of("chatbot_sessions", "upsert")[0];
  assert.deepEqual(up.payload, {
    phone_number: PHONE,
    flow: "intake",
    lead_id: LEAD,
    current_step: "intake_awaiting_documents",
    collected_data: { child_name: "Ana Souza", insurer_name: "Unimed" },
    updated_at: NOW_ISO,
  });
  assert.deepEqual(up.options, { onConflict: "phone_number" });
  // a sessão só é gravada depois do envio e do log
  assert.ok(fake.calls.indexOf(msg) < fake.calls.indexOf(up));
});

test("start: com TWILIO_INTAKE_TEMPLATE_CONTENT_SID envia template com convênio e criança", async () => {
  const { startIntakeConversation } = await load();
  process.env.TWILIO_INTAKE_TEMPLATE_CONTENT_SID = "HX123";
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  await startIntakeConversation(LEAD);
  assert.equal(sent[0].contentSid, "HX123");
  assert.deepEqual(sent[0].contentVariables, { "1": "Unimed", "2": "Ana Souza" });
});

test("start: convênio como array e nomes ausentes usam os textos padrão", async () => {
  const { startIntakeConversation } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow({ insurers: [{ name: "Amil" }], patient_full_name: null }), error: null });
  await startIntakeConversation(LEAD);
  assert.match(sent[0].message, /\*Amil\* o encaminhamento de \*seu\(sua\) filho\(a\)\*/);
  fake.reset();
  sent = [];
  fake.when("insurance_intake_leads", "select", { data: leadRow({ insurers: null }), error: null });
  await startIntakeConversation(LEAD);
  assert.match(sent[0].message, /\*seu plano de saúde\*/);
});

test("start: falha no envio devolve o erro e não registra mensagem nem sessão", async () => {
  const { startIntakeConversation } = await load();
  sendResult = { success: false, error: "63016" };
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  assert.deepEqual(await startIntakeConversation(LEAD), { success: false, error: "63016" });
  assert.equal(nonSelect().length, 0);
  sendResult = { success: false };
  const r = await startIntakeConversation(LEAD);
  assert.equal(r.error, "Falha ao enviar mensagem via WhatsApp.");
});

test("start: lead sem conversa cria uma, grava no lead e usa nas mensagens", async () => {
  const { startIntakeConversation } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow({ conversation_id: null }), error: null });
  await startIntakeConversation(LEAD);
  assert.deepEqual(convCreated, [{ phoneNumber: PHONE, patientId: "p1", guardianId: "g1" }]);
  const link = fake.of("insurance_intake_leads", "update")[0];
  assert.deepEqual(link.payload, { conversation_id: "conv-new" });
  assert.equal(fake.of("messages", "insert")[0].payload.conversation_id, "conv-new");
});

test("start: erro ao criar a conversa é logado; sem mensagem gravada mas a sessão abre e devolve sucesso", async () => {
  const { startIntakeConversation } = await load();
  convCreateThrows = true;
  fake.when("insurance_intake_leads", "select", { data: leadRow({ conversation_id: null }), error: null });
  const { v, errs } = await silence(() => startIntakeConversation(LEAD));
  assert.deepEqual(v, { success: true });
  assert.equal(errs.length, 1);
  assert.equal(fake.of("messages").length, 0);
  assert.equal(fake.of("chatbot_sessions", "upsert").length, 1);
});

// ---------------------------------------------------------------- pushIntakeUpdate / setIntakeAwaitingSlot

test("push: lead sem paciente/telefone devolve erro e não envia", async () => {
  const { pushIntakeUpdate } = await load();
  assert.deepEqual(await pushIntakeUpdate(LEAD, "oi"), { success: false, error: "Lead sem paciente ou telefone." });
  assert.equal(sent.length, 0);
});

test("push: envia o texto, grava a mensagem do bot e atualiza prévia e last_message_at", async () => {
  const { pushIntakeUpdate } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  assert.deepEqual(await pushIntakeUpdate(LEAD, "Aprovado!"), { success: true });
  assert.deepEqual(sent, [{ to: PHONE, message: "Aprovado!" }]);
  const msg = fake.of("messages", "insert")[0];
  assert.equal(msg.payload.body, "Aprovado!");
  assert.equal(msg.payload.guardian_id, "g1");
  assert.equal(msg.payload.conversation_id, "conv-1");
  const upd = fake.of("twilio_conversations", "update")[0];
  assert.equal(upd.payload.last_message_at, NOW_ISO);
  assert.equal(upd.payload.last_message_preview, "Aprovado!");
  assert.equal(fake.filterVal(upd, "id"), "conv-1");
});

test("push: sem conversa no lead, localiza/cria uma; falha ao localizar é logada e nada é gravado", async () => {
  const { pushIntakeUpdate } = await load();
  fake.when("insurance_intake_leads", "select", { data: leadRow({ conversation_id: null, guardian_id: null }), error: null });
  await pushIntakeUpdate(LEAD, "x");
  assert.deepEqual(convCreated[0], { phoneNumber: PHONE, patientId: "p1", guardianId: undefined });
  assert.equal(fake.of("messages", "insert")[0].payload.conversation_id, "conv-new");

  fake.calls.length = 0;
  convCreateThrows = true;
  const { v, errs } = await silence(() => pushIntakeUpdate(LEAD, "y"));
  assert.equal(v.success, true);
  assert.equal(errs.length, 1);
  assert.equal(fake.of("messages").length, 0);
});

test("push: envio falho ainda grava a mensagem como failed e devolve o erro do provedor", async () => {
  const { pushIntakeUpdate } = await load();
  sendResult = { success: false, error: "fora da janela" };
  fake.when("insurance_intake_leads", "select", { data: leadRow(), error: null });
  assert.deepEqual(await pushIntakeUpdate(LEAD, "z"), { success: false, error: "fora da janela" });
  assert.equal(fake.of("messages", "insert")[0].payload.delivery_status, "failed");
});

test("setIntakeAwaitingSlot: mescla os horários no collected_data existente e avança para intake_awaiting_slot", async () => {
  const { setIntakeAwaitingSlot } = await load();
  fake.when("chatbot_sessions", "select", { data: { collected_data: { child_name: "Ana" } }, error: null });
  const slots = [{ index: 1, label: "seg", starts_at: "a", ends_at: "b", therapist_id: "t", room_id: "r" }];
  await setIntakeAwaitingSlot(LEAD, PHONE, slots);
  const up = fake.of("chatbot_sessions", "upsert")[0];
  assert.deepEqual(up.payload, {
    phone_number: PHONE,
    flow: "intake",
    lead_id: LEAD,
    current_step: "intake_awaiting_slot",
    collected_data: { child_name: "Ana", available_slots: slots },
    updated_at: NOW_ISO,
  });
});

test("setIntakeAwaitingSlot: sem sessão prévia grava só os horários", async () => {
  const { setIntakeAwaitingSlot } = await load();
  await setIntakeAwaitingSlot(LEAD, PHONE, []);
  assert.deepEqual(fake.of("chatbot_sessions", "upsert")[0].payload.collected_data, { available_slots: [] });
});

// ---------------------------------------------------------------- processIntakeBotStep: portões

const session = (step: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  phone_number: PHONE,
  flow: "intake",
  lead_id: LEAD,
  current_step: step,
  collected_data: { child_name: "Ana", ...extra },
  ...over,
});
const NOT_HANDLED = { handled: false, replyMessage: "" };

test("bot: sem sessão, flow diferente ou etapa que não começa com intake_ => não trata e não grava", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, null);
  assert.deepEqual(await processIntakeBotStep({ from: "whatsapp:+5511999990000", body: "oi" }), NOT_HANDLED);
  fake.reset();
  statefulSession(fake, session("intake_awaiting_documents", {}, { flow: "eval_offer" }));
  assert.deepEqual(await processIntakeBotStep({ from: PHONE, body: "oi" }), NOT_HANDLED);
  fake.reset();
  statefulSession(fake, session("awaiting_plan"));
  assert.deepEqual(await processIntakeBotStep({ from: PHONE, body: "oi" }), NOT_HANDLED);
  assert.equal(nonSelect().length, 0);
});

test("bot: sem lead e sem patient_id na sessão => não trata", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_documents", {}, { lead_id: null }));
  assert.deepEqual(await processIntakeBotStep({ from: PHONE, body: "oi" }), NOT_HANDLED);
});

test("PINADO: sem lead (só patient_id), fora da escolha de horário NADA é tratado, nem PARAR nem AJUDA", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_documents", { patient_id: "p1" }, { lead_id: null }));
  for (const body of ["oi", "ajuda", "parar"]) {
    assert.deepEqual(await processIntakeBotStep({ from: PHONE, body }), NOT_HANDLED);
  }
  assert.equal(nonSelect().length, 0);
});

test("sem lead (só patient_id) na escolha de horário: PARAR encerra a sessão e não mexe em lead", async () => {
  const { processIntakeBotStep } = await load();
  const st = statefulSession(fake, session("intake_awaiting_slot", { patient_id: "p1" }, { lead_id: null }));
  const r = await processIntakeBotStep({ from: PHONE, body: "parar" });
  assert.equal(r.handled, true);
  assert.equal(st.row?.current_step, "idle");
  assert.equal(fake.of("insurance_intake_leads", "update").length, 0);
});

for (const word of ["PARAR", "sair", " Parar "]) {
  test(`bot: '${word.trim()}' encerra a sessão (idle) e cancela o lead por opt-out`, async () => {
    const { processIntakeBotStep } = await load();
    statefulSession(fake, session("intake_awaiting_documents"));
    const r = await processIntakeBotStep({ from: PHONE, body: word });
    assert.deepEqual(r, { handled: true, replyMessage: "Tudo bem, encerramos por aqui. Se precisar, é só chamar a clínica diretamente. 🙏" });
    assert.deepEqual(fake.of("chatbot_sessions", "update")[0].payload, { current_step: "idle", updated_at: NOW_ISO });
    const lead = fake.of("insurance_intake_leads", "update")[0];
    assert.deepEqual(lead.payload, { status: "cancelled", status_reason: "opt_out", cancelled_at: NOW_ISO });
    assert.equal(fake.filterVal(lead, "id"), LEAD);
  });
}

test("PINADO: PARAR zera só current_step; flow/lead_id/collected_data ficam na sessão", async () => {
  const { processIntakeBotStep } = await load();
  const st = statefulSession(fake, session("intake_pending_supervisor"));
  await processIntakeBotStep({ from: PHONE, body: "PARAR" });
  assert.equal(st.row?.current_step, "idle");
  assert.equal(st.row?.flow, "intake");
  assert.equal(st.row?.lead_id, LEAD);
});

test("bot: AJUDA explica os documentos sem gravar nada", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_card_number"));
  const r = await processIntakeBotStep({ from: PHONE, body: "ajuda" });
  assert.match(r.replyMessage, /Laudo e da Carteirinha/);
  assert.match(r.replyMessage, /\*PRONTO\*/);
  assert.equal(nonSelect().length, 0);
});

// ---------------------------------------------------------------- intake_awaiting_documents

const media = (...urls: string[]) => urls.map((url) => ({ url, contentType: "image/jpeg" }));
const docSession = () => statefulSession(fake, session("intake_awaiting_documents"));

test("docs: sem arquivo nem PRONTO => lembra o que enviar", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 0);
  const r = await processIntakeBotStep({ from: PHONE, body: "oi" });
  assert.match(r.replyMessage, /^Aguardando os documentos/);
  assert.equal(nonSelect().length, 0);
});

test("docs: PRONTO sem nenhum arquivo => avisa e não avança", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 0);
  const r = await processIntakeBotStep({ from: PHONE, body: "pronto" });
  assert.match(r.replyMessage, /^Ainda não recebemos nenhum arquivo/);
  assert.equal(fake.of("chatbot_sessions", "update").length, 0);
});

test("docs: arquivo válido é enviado ao storage, gravado no lead com hash, extração disparada e contagem informada", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 1);
  downloads["u1"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: { id: "f1" }, error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.equal(r.replyMessage, "Recebido! Já são *1 arquivo(s)*. Pode mandar os outros ou, se já enviou tudo, responda *PRONTO*.");
  assert.equal(fake.uploads.length, 1);
  assert.equal(fake.uploads[0].path, `intake/leads/${LEAD}/1-${NOW_MS}.jpg`);
  assert.deepEqual(fake.uploads[0].options, { contentType: "image/jpeg", upsert: false });
  const ins = fake.of("insurance_intake_lead_files", "insert")[0];
  assert.equal(ins.payload.lead_id, LEAD);
  assert.equal(ins.payload.storage_path, fake.uploads[0].path);
  assert.equal(ins.payload.content_sha256, "h1");
  assert.equal(ins.payload.twilio_media_url, "u1");
  assert.equal(ins.payload.mime_type, "image/jpeg");
  assert.equal(ins.payload.size_bytes, 10);
  assert.deepEqual(extractions, ["f1"]);
  const last = fake.of("insurance_intake_leads", "update")[0];
  assert.deepEqual(last.payload, { last_file_at: NOW_ISO });
  assert.equal(fake.of("chatbot_sessions", "update").length, 0);
});

test("docs: o terceiro arquivo avança sozinho; sem número do cartão pergunta o número", async () => {
  const { processIntakeBotStep } = await load();
  const st = docSession();
  leadFiles([], 3);
  fake.when("insurance_intake_leads", "select", { data: { card_number: "  " }, error: null });
  downloads["u1"] = file("h1");
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.match(r.replyMessage, /^Documentos recebidos! 🎉 Falta só um detalhe/);
  assert.equal(st.row?.current_step, "intake_awaiting_card_number");
});

test("docs: PRONTO com arquivos e número do cartão já conhecido => vai direto para o supervisor", async () => {
  const { processIntakeBotStep } = await load();
  const st = docSession();
  leadFiles(["h1"], 2);
  fake.when("insurance_intake_leads", "select", { data: { card_number: "123456" }, error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "Pronto" });
  assert.match(r.replyMessage, /^Tudo certo! 🎉 Recebemos os documentos\./);
  assert.equal(st.row?.current_step, "intake_pending_supervisor");
  const lead = fake.of("insurance_intake_leads", "update")[0];
  assert.deepEqual(lead.payload, { status: "pending_supervisor" });
  assert.equal(fake.filterVal(lead, "id"), LEAD);
  // sessão primeiro, lead depois
  assert.ok(fake.calls.indexOf(fake.of("chatbot_sessions", "update")[0]) < fake.calls.indexOf(lead));
});

test("docs: foto repetida (mesmo hash) responde duplicado e não grava", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles(["h1"], 1);
  downloads["u1"] = file("h1");
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.equal(r.replyMessage, DUPLICATE_MEDIA_REPLY);
  assert.equal(fake.uploads.length, 0);
  assert.equal(fake.of("insurance_intake_lead_files", "insert").length, 0);
});

test("docs: formato não suportado ou arquivo grande demais => pede reenvio em JPG/PNG/PDF", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 0);
  downloads["gif"] = file("g", { mime: "image/gif" });
  downloads["big"] = file("b", { buffer: new Uint8Array(2000) });
  const expected = "Só conseguimos ler fotos (JPG/PNG) e PDF, até 25MB. Pode reenviar nesse formato?";
  assert.equal((await processIntakeBotStep({ from: PHONE, body: "", media: media("gif") })).replyMessage, expected);
  assert.equal((await processIntakeBotStep({ from: PHONE, body: "", media: media("big") })).replyMessage, expected);
  assert.equal(fake.uploads.length, 0);
});

test("docs: falha no download ou no upload => 'não conseguimos salvar'; nada gravado", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 0);
  const expected = "Não conseguimos salvar o arquivo agora. Pode tentar enviar de novo em alguns instantes?";
  assert.equal((await processIntakeBotStep({ from: PHONE, body: "", media: media("naoexiste") })).replyMessage, expected);
  downloads["u1"] = file("h1");
  fake.setUploadResult({ error: { message: "bucket" } });
  assert.equal((await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") })).replyMessage, expected);
  assert.equal(fake.of("insurance_intake_lead_files", "insert").length, 0);
});

test("docs: unsupported tem prioridade sobre duplicado e falha na mensagem final", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles(["h1"], 1);
  downloads["dup"] = file("h1");
  downloads["gif"] = file("g", { mime: "image/gif" });
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("dup", "gif") });
  assert.match(r.replyMessage, /^Só conseguimos ler fotos/);
});

test("PINADO: insert que viola unicidade (reentrega) não conta o arquivo, mas o arquivo JÁ foi para o storage e a resposta é a de espera", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 1);
  downloads["u1"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: null, error: { code: "23505" } });
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.match(r.replyMessage, /^Aguardando os documentos/);
  assert.equal(fake.uploads.length, 1);
  assert.equal(extractions.length, 0);
  assert.equal(fake.of("insurance_intake_leads", "update").length, 0);
});

test("docs: dois arquivos na mesma mensagem recebem índices sequenciais e hashes iguais são deduplicados dentro da mensagem", async () => {
  const { processIntakeBotStep } = await load();
  docSession();
  leadFiles([], 0);
  downloads["u1"] = file("h1");
  downloads["u2"] = file("h2", { mime: "application/pdf" });
  downloads["u3"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: { id: "fx" }, error: null });
  await processIntakeBotStep({ from: PHONE, body: "", media: media("u1", "u2", "u3") });
  assert.deepEqual(
    fake.uploads.map((u) => u.path),
    [`intake/leads/${LEAD}/0-${NOW_MS}.jpg`, `intake/leads/${LEAD}/1-${NOW_MS}.pdf`],
  );
});

// ---------------------------------------------------------------- intake_awaiting_card_number

test("cartão: número curto (menos de 6 alfanuméricos) é recusado sem gravar", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_card_number"));
  leadFiles([], 0);
  const r = await processIntakeBotStep({ from: PHONE, body: "12-34 5" });
  assert.match(r.replyMessage, /^Não consegui identificar o número/);
  assert.equal(fake.of("insurance_intake_leads", "update").length, 0);
});

test("cartão: limite — 5 alfanuméricos recusa, 6 aceita", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_card_number"));
  leadFiles([], 0);
  assert.match((await processIntakeBotStep({ from: PHONE, body: "AB-123" })).replyMessage, /^Não consegui identificar o número/);
  assert.match((await processIntakeBotStep({ from: PHONE, body: "AB-1234" })).replyMessage, /^Tudo certo!/);
});

test("cartão: grava só letras e números e envia o lead ao supervisor", async () => {
  const { processIntakeBotStep } = await load();
  const st = statefulSession(fake, session("intake_awaiting_card_number"));
  leadFiles([], 0);
  const r = await processIntakeBotStep({ from: PHONE, body: "0 123 456789 00-1" });
  assert.match(r.replyMessage, /^Tudo certo! 🎉/);
  const updates = fake.of("insurance_intake_leads", "update");
  assert.deepEqual(updates[0].payload, { card_number: "012345678900" + "1" });
  assert.deepEqual(updates[1].payload, { status: "pending_supervisor" });
  assert.equal(st.row?.current_step, "intake_pending_supervisor");
});

test("cartão: arquivo que chega nessa etapa ainda é anexado ao lead", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_awaiting_card_number"));
  leadFiles([], 2);
  downloads["u1"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: { id: "f7" }, error: null });
  await processIntakeBotStep({ from: PHONE, body: "x", media: media("u1") });
  assert.equal(fake.uploads[0].path, `intake/leads/${LEAD}/2-${NOW_MS}.jpg`);
  assert.deepEqual(extractions, ["f7"]);
  assert.deepEqual(fake.of("insurance_intake_leads", "update")[0].payload, { last_file_at: NOW_ISO });
});

test("anexo extra: tipo inválido, grande demais, duplicado ou falha de download são ignorados em silêncio", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_pending_supervisor"));
  leadFiles(["h1"], 1);
  downloads["gif"] = file("g", { mime: "image/gif" });
  downloads["big"] = file("b", { buffer: new Uint8Array(5000) });
  downloads["dup"] = file("h1");
  const r = await processIntakeBotStep({ from: PHONE, body: "", media: media("gif", "big", "dup", "falha") });
  assert.match(r.replyMessage, /^Seus documentos já estão com a nossa equipe/);
  assert.equal(fake.uploads.length, 0);
  assert.equal(nonSelect().length, 0);
});

test("anexo extra com upload ok mas insert sem retorno atualiza last_file_at e não dispara extração", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_pending_supervisor"));
  leadFiles([], 0);
  downloads["u1"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: null, error: null });
  await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.equal(extractions.length, 0);
  assert.equal(fake.of("insurance_intake_leads", "update").length, 1);
});

// ---------------------------------------------------------------- intake_awaiting_slot

const SLOT = { index: 1, label: "seg 10h", starts_at: "2026-11-16T13:00:00.000Z", ends_at: "2026-11-16T13:50:00.000Z", therapist_id: "t1", room_id: "r1" };
const ABA_SLOT = { ...SLOT, index: 2, aba_class_id: "cls1", ends_at: "2026-11-16T15:00:00.000Z" };
const slotSession = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  statefulSession(fake, session("intake_awaiting_slot", { available_slots: [SLOT, ABA_SLOT], ...extra }, over));

test("horário: número inexistente, zero ou texto => opção inválida sem tocar no banco", async () => {
  const { processIntakeBotStep } = await load();
  slotSession();
  for (const body of ["9", "0", "abc", ""]) {
    const r = await processIntakeBotStep({ from: PHONE, body });
    assert.match(r.replyMessage, /^Opção inválida/);
  }
  assert.equal(fake.rpcCalls.length, 0);
  assert.equal(nonSelect().length, 0);
});

test("horário: lead escolhe avaliação de 50 min => RPC book_intake_lead_slot_atomic, sessão volta a idle e vem a confirmação", async () => {
  const { processIntakeBotStep } = await load();
  const st = slotSession();
  fake.whenRpc("book_intake_lead_slot_atomic", { data: { success: true }, error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "1" });
  assert.deepEqual(fake.rpcCalls, [
    {
      name: "book_intake_lead_slot_atomic",
      args: { p_lead_id: LEAD, p_therapist_id: "t1", p_room_id: "r1", p_starts_at: SLOT.starts_at, p_ends_at: SLOT.ends_at },
    },
  ]);
  assert.match(r.replyMessage, /^⏳ \*Horário em aprovação!\*/);
  assert.match(r.replyMessage, /\*Paciente:\* Ana/);
  assert.match(r.replyMessage, /segunda-feira, 16 de novembro de 2026/);
  assert.match(r.replyMessage, /10:00/);
  assert.doesNotMatch(r.replyMessage, /Duração/);
  assert.equal(st.row?.current_step, "idle");
  assert.deepEqual(st.row?.collected_data, {});
});

test("horário: opção de treino ABA usa book_aba_training_slot_atomic e informa o bloco de 2h", async () => {
  const { processIntakeBotStep } = await load();
  slotSession();
  fake.whenRpc("book_aba_training_slot_atomic", { data: { success: true }, error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "2" });
  assert.deepEqual(fake.rpcCalls, [
    { name: "book_aba_training_slot_atomic", args: { p_lead_id: LEAD, p_class_id: "cls1", p_therapist_id: "t1", p_starts_at: ABA_SLOT.starts_at } },
  ]);
  assert.match(r.replyMessage, /Duração:\* bloco de 2h \(3 sessões de 40min\)/);
});

test("horário: RPC recusa ou erra => devolve o motivo e mantém a etapa (sessão intacta)", async () => {
  const { processIntakeBotStep } = await load();
  const st = slotSession();
  fake.whenRpc("book_intake_lead_slot_atomic", { data: { success: false, error: "Horário ocupado." }, error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "1" });
  assert.equal(r.replyMessage, "⚠️ Horário ocupado.\n\nResponda com outro número de horário vago.");
  assert.equal(st.row?.current_step, "intake_awaiting_slot");
  fake.rpcCalls.length = 0;
  fake.reset();
  statefulSession(fake, session("intake_awaiting_slot", { available_slots: [SLOT] }));
  fake.whenRpc("book_intake_lead_slot_atomic", { data: null, error: { message: "rpc caiu" } });
  assert.match((await processIntakeBotStep({ from: PHONE, body: "1" })).replyMessage, /rpc caiu/);
  fake.reset();
  statefulSession(fake, session("intake_awaiting_slot", { available_slots: [SLOT] }));
  assert.match((await processIntakeBotStep({ from: PHONE, body: "1" })).replyMessage, /Erro ao efetuar a reserva\./);
});

test("horário: sem lead mas com patient_id, conflito de agenda avisa e não cria consulta", async () => {
  const { processIntakeBotStep } = await load();
  slotSession({ lead_id: null }, { patient_id: "p1" });
  fake.when("appointments", "select", { data: [{ id: "a1" }], error: null });
  const r = await processIntakeBotStep({ from: PHONE, body: "1" });
  assert.match(r.replyMessage, /^⚠️ Esse horário acabou de ser ocupado/);
  const q = fake.of("appointments", "select")[0];
  assert.equal(fake.filterVal(q, "starts_at", "lt"), SLOT.ends_at);
  assert.equal(fake.filterVal(q, "ends_at", "gt"), SLOT.starts_at);
  assert.ok(Array.isArray(fake.filterVal(q, "status", "in")));
  assert.equal(fake.of("appointments", "insert").length, 0);
  assert.equal(fake.rpcCalls.length, 0);
});

test("horário: sem lead, agenda livre => cria avaliação provisória agendada e zera a sessão", async () => {
  const { processIntakeBotStep } = await load();
  const st = slotSession({ lead_id: null }, { patient_id: "p1" });
  const r = await processIntakeBotStep({ from: PHONE, body: "1" });
  const ins = fake.of("appointments", "insert")[0];
  assert.deepEqual(ins.payload, {
    patient_id: "p1",
    therapist_id: "t1",
    room_id: "r1",
    starts_at: SLOT.starts_at,
    ends_at: SLOT.ends_at,
    status: "agendada",
    is_evaluation: true,
    is_provisional: true,
    modality: "individual",
    discipline: "Avaliação Multifuncional",
  });
  assert.match(r.replyMessage, /^⏳ \*Horário em aprovação!\*/);
  assert.equal(st.row?.current_step, "idle");
});

test("horário: sem lead, erro ao inserir a consulta => pede outro horário e mantém a etapa", async () => {
  const { processIntakeBotStep } = await load();
  const st = slotSession({ lead_id: null }, { patient_id: "p1" });
  fake.when("appointments", "insert", { data: null, error: { message: "x" } });
  const r = await processIntakeBotStep({ from: PHONE, body: "1" });
  assert.equal(r.replyMessage, "⚠️ Erro ao registrar a reserva. Responda com outro número de horário vago.");
  assert.equal(st.row?.current_step, "intake_awaiting_slot");
});

test("horário: confirmação mostra '—' quando a sessão não tem nome da criança", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, { ...session("intake_awaiting_slot"), collected_data: { available_slots: [SLOT] } });
  fake.whenRpc("book_intake_lead_slot_atomic", { data: { success: true }, error: null });
  assert.match((await processIntakeBotStep({ from: PHONE, body: "1" })).replyMessage, /Paciente:\* —/);
});

test("horário: 'parar' vale também na escolha do horário", async () => {
  const { processIntakeBotStep } = await load();
  const st = slotSession();
  await processIntakeBotStep({ from: PHONE, body: "parar" });
  assert.equal(st.row?.current_step, "idle");
  assert.equal(fake.of("insurance_intake_leads", "update")[0].payload.status, "cancelled");
});

test("etapa intake_completed (ou desconhecida com prefixo intake_) não é tratada", async () => {
  const { processIntakeBotStep } = await load();
  statefulSession(fake, session("intake_completed"));
  assert.deepEqual(await processIntakeBotStep({ from: PHONE, body: "oi" }), NOT_HANDLED);
});

test("fluxo completo: documentos, número do cartão, supervisor e escolha de horário", async () => {
  const { processIntakeBotStep, setIntakeAwaitingSlot } = await load();
  const st = docSession();
  leadFiles([], 1);
  downloads["u1"] = file("h1");
  fake.when("insurance_intake_lead_files", "insert", { data: { id: "f1" }, error: null });
  fake.when("insurance_intake_leads", "select", { data: { card_number: null }, error: null });
  await processIntakeBotStep({ from: PHONE, body: "", media: media("u1") });
  assert.equal(st.row?.current_step, "intake_awaiting_documents");
  await processIntakeBotStep({ from: PHONE, body: "PRONTO" });
  assert.equal(st.row?.current_step, "intake_awaiting_card_number");
  await processIntakeBotStep({ from: PHONE, body: "ABC123456" });
  assert.equal(st.row?.current_step, "intake_pending_supervisor");
  await setIntakeAwaitingSlot(LEAD, PHONE, [SLOT]);
  assert.equal(st.row?.current_step, "intake_awaiting_slot");
  fake.whenRpc("book_intake_lead_slot_atomic", { data: { success: true }, error: null });
  await processIntakeBotStep({ from: PHONE, body: "1" });
  assert.equal(st.row?.current_step, "idle");
});
