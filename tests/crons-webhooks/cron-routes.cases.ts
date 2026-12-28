// Comportamento de cada rota de cron depois da autorizacao: o que le, o que grava, o que responde.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { installMocks, state, callsOf, resetState, fake, cronRequest, captureConsole, restoreConsole, CRON_SECRET } from "../helpers/crons-webhooks-mocks.ts";

installMocks();

const NOW = new Date("2026-09-15T15:00:00.000Z");
const ENV_KEYS = ["CRON_SECRET", "SUPABASE_URL", "GOOGLE_CALENDAR_WEBHOOK_SECRET"];
const savedEnv: Record<string, string | undefined> = {};
let fetchMock: ReturnType<typeof mock.method> | null = null;
const fetchCalls: { url: string; init: RequestInit }[] = [];

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.CRON_SECRET = CRON_SECRET;
  process.env.SUPABASE_URL = "https://proj.supabase.co";
  process.env.GOOGLE_CALENDAR_WEBHOOK_SECRET = "wh-secret";
  resetState();
  captureConsole();
  fetchCalls.length = 0;
  mock.timers.enable({ apis: ["Date"], now: NOW });
});

afterEach(() => {
  mock.timers.reset();
  restoreConsole();
  fetchMock?.mock.restore();
  fetchMock = null;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

after(() => mock.reset());

function stubFetch(impl: (url: string, init: RequestInit) => Promise<{ ok: boolean }>) {
  fetchMock = mock.method(globalThis, "fetch", (async (url: string, init: RequestInit) => {
    fetchCalls.push({ url, init });
    return impl(url, init);
  }) as typeof fetch);
}

const errorLogs = () => state.logs.filter((l) => l[0] === "error");

// ---------------------------------------------------------------- extractions/process

test("extractions: processa ate 3 rascunhos e devolve processed + results", async () => {
  state.impl.claimAndProcessDrafts = async () => [{ id: "d1" }, { id: "d2" }];
  const { POST } = await import("@/app/api/extractions/process/route");
  const res = await POST(cronRequest("http://x/api/extractions/process"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { processed: 2, results: [{ id: "d1" }, { id: "d2" }] });
  assert.deepEqual(callsOf("claimAndProcessDrafts")[0].args, [{ limit: 3, draftId: undefined }]);
});

test("extractions: ?draft=<id> forca um rascunho; ?draft= vazio vira undefined", async () => {
  const { POST } = await import("@/app/api/extractions/process/route");
  await POST(cronRequest("http://x/api/extractions/process?draft=abc"));
  await POST(cronRequest("http://x/api/extractions/process?draft="));
  assert.deepEqual(callsOf("claimAndProcessDrafts")[0].args, [{ limit: 3, draftId: "abc" }]);
  assert.deepEqual(callsOf("claimAndProcessDrafts")[1].args, [{ limit: 3, draftId: undefined }]);
});

test("extractions: erro interno vira 500 {success:false,error:'Erro interno'} e loga", async () => {
  state.impl.claimAndProcessDrafts = async () => {
    throw new Error("gemini fora");
  };
  const { POST } = await import("@/app/api/extractions/process/route");
  const res = await POST(cronRequest("http://x/api/extractions/process"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno" });
  assert.equal(errorLogs().length, 1);
});

// ---------------------------------------------------------------- intake/process

test("intake: processa ate 2 lotes e depois varre leads parados", async () => {
  state.impl.claimAndProcessIntakeBatches = async () => [{ id: "b1" }];
  state.impl.sweepIntakeLeadsAwaitingDocuments = async () => 4;
  const { POST } = await import("@/app/api/intake/process/route");
  const res = await POST(cronRequest("http://x/api/intake/process"));
  assert.deepEqual(await res.json(), { processed: 1, results: [{ id: "b1" }], swept: 4 });
  assert.deepEqual(callsOf("claimAndProcessIntakeBatches")[0].args, [{ limit: 2, batchId: undefined }]);
  // ordem: lotes antes da varredura
  assert.deepEqual(state.calls.map((c) => c.name), ["claimAndProcessIntakeBatches", "sweepIntakeLeadsAwaitingDocuments"]);
});

test("intake: ?batch=<id> processa so aquele lote e NAO varre (swept 0)", async () => {
  state.impl.sweepIntakeLeadsAwaitingDocuments = async () => 9;
  const { POST } = await import("@/app/api/intake/process/route");
  const res = await POST(cronRequest("http://x/api/intake/process?batch=lote-7"));
  assert.deepEqual(await res.json(), { processed: 0, results: [], swept: 0 });
  assert.deepEqual(callsOf("claimAndProcessIntakeBatches")[0].args, [{ limit: 2, batchId: "lote-7" }]);
  assert.equal(callsOf("sweepIntakeLeadsAwaitingDocuments").length, 0);
});

test("intake: falha na varredura vira 500 mesmo com os lotes ja processados (PINADO: o resultado dos lotes se perde na resposta)", async () => {
  state.impl.claimAndProcessIntakeBatches = async () => [{ id: "b1" }];
  state.impl.sweepIntakeLeadsAwaitingDocuments = async () => {
    throw new Error("db");
  };
  const { POST } = await import("@/app/api/intake/process/route");
  const res = await POST(cronRequest("http://x/api/intake/process"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { success: false, error: "Erro interno" });
  assert.equal(callsOf("claimAndProcessIntakeBatches").length, 1);
});

test("intake: falha ao processar lotes vira 500 e nao varre", async () => {
  state.impl.claimAndProcessIntakeBatches = async () => {
    throw new Error("x");
  };
  const { POST } = await import("@/app/api/intake/process/route");
  const res = await POST(cronRequest("http://x/api/intake/process"));
  assert.equal(res.status, 500);
  assert.equal(callsOf("sweepIntakeLeadsAwaitingDocuments").length, 0);
});

// ---------------------------------------------------------------- google-calendar/reconcile

const RECONCILE = "http://x/api/google-calendar/reconcile";

test("reconcile: sem SUPABASE_URL ou sem segredo do webhook responde 500 not_configured sem abrir o banco", async () => {
  const { POST } = await import("@/app/api/google-calendar/reconcile/route");
  delete process.env.SUPABASE_URL;
  let res = await POST(cronRequest(RECONCILE));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "not_configured" });
  process.env.SUPABASE_URL = "https://proj.supabase.co";
  delete process.env.GOOGLE_CALENDAR_WEBHOOK_SECRET;
  res = await POST(cronRequest(RECONCILE));
  assert.equal(res.status, 500);
  assert.equal(state.adminCreated, 0);
  assert.equal(errorLogs().length, 2);
});

test("reconcile: busca atendimentos futuros pending/failed e reinvoca a funcao de cada um", async () => {
  const rec1 = { id: "a1", patient_id: "p1", starts_at: "2026-09-16T12:00:00Z" };
  const rec2 = { id: "a2", patient_id: "p2", starts_at: "2026-09-17T12:00:00Z" };
  fake.script("appointments", "select", { data: [rec1, rec2] });
  stubFetch(async () => ({ ok: true }));
  const { POST } = await import("@/app/api/google-calendar/reconcile/route");
  const res = await POST(cronRequest(RECONCILE));
  assert.deepEqual(await res.json(), { synced: 2, failed: 0 });

  const q = fake.of("appointments", "select")[0];
  assert.match(q.columns!, /google_event_id/);
  assert.deepEqual(q.filters, [
    ["in", "google_calendar_sync_status", ["pending", "failed"]],
    ["gt", "starts_at", NOW.toISOString()],
  ]);
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0].url, "https://proj.supabase.co/functions/v1/sync-google-calendar");
  assert.equal(fetchCalls[0].init.method, "POST");
  assert.deepEqual(fetchCalls[0].init.headers, { "Content-Type": "application/json", "X-Webhook-Secret": "wh-secret" });
  assert.deepEqual(JSON.parse(fetchCalls[0].init.body as string), { type: "UPDATE", table: "appointments", record: rec1 });
  assert.deepEqual(JSON.parse(fetchCalls[1].init.body as string).record, rec2);
});

test("reconcile: resposta nao-ok conta como failed; excecao do fetch conta como failed e segue para o proximo", async () => {
  fake.script("appointments", "select", { data: [{ id: "a1" }, { id: "a2" }, { id: "a3" }] });
  let n = 0;
  stubFetch(async () => {
    n += 1;
    if (n === 1) return { ok: false };
    if (n === 2) throw new Error("rede");
    return { ok: true };
  });
  const { POST } = await import("@/app/api/google-calendar/reconcile/route");
  const res = await POST(cronRequest(RECONCILE));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { synced: 1, failed: 2 });
  assert.equal(errorLogs().length, 1);
});

test("reconcile: sem pendencias (data null) devolve zeros e nao chama a funcao", async () => {
  stubFetch(async () => ({ ok: true }));
  const { POST } = await import("@/app/api/google-calendar/reconcile/route");
  const res = await POST(cronRequest(RECONCILE));
  assert.deepEqual(await res.json(), { synced: 0, failed: 0 });
  assert.equal(fetchCalls.length, 0);
});

test("reconcile: erro na consulta responde 500 query_failed e nao chama a funcao", async () => {
  fake.script("appointments", "select", { error: { message: "boom" } });
  stubFetch(async () => ({ ok: true }));
  const { POST } = await import("@/app/api/google-calendar/reconcile/route");
  const res = await POST(cronRequest(RECONCILE));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "query_failed" });
  assert.equal(fetchCalls.length, 0);
});

// ---------------------------------------------------------------- twilio/absence/trigger

const ABSENCE = "http://x/api/twilio/absence/trigger";
const alert = { id: "al1", patient_id: "p1", consecutive_faltas: 3, faltas_pct_3m: 60 };

function scriptAbsence(opts: { guardians?: unknown[] | null; patientName?: string | null; lastAbsence?: string | null } = {}) {
  fake.script("absence_alerts", "select", { data: [alert] });
  fake.script("guardians", "select", { data: opts.guardians === undefined ? [{ id: "g1", full_name: "Maria Souza", phone: "+5511999990000", is_financial: true }] : opts.guardians });
  fake.script("patients", "select", { data: opts.patientName === null ? null : { full_name: opts.patientName ?? "Joao Pedro Lima" } });
  fake.script("appointments", "select", { data: opts.lastAbsence ? { starts_at: opts.lastAbsence } : null });
}

test("absence: refresh_absence_alerts com erro responde 500 refresh_failed e nao le alertas", async () => {
  fake.scriptRpc("refresh_absence_alerts", { error: { message: "x" } });
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "refresh_failed" });
  assert.equal(fake.of("absence_alerts").length, 0);
});

test("absence: sem alertas pendentes devolve zeros; consulta so status=pendente", async () => {
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.deepEqual(await res.json(), { sent: 0, failed: 0 });
  assert.equal(fake.of("rpc:refresh_absence_alerts").length, 1);
  assert.deepEqual(fake.of("absence_alerts", "select")[0].filters, [["eq", "status", "pendente"]]);
});

test("absence: alerta sem responsavel ou responsavel sem telefone conta failed e nao envia nem grava", async () => {
  fake.script("absence_alerts", "select", { data: [alert, { ...alert, id: "al2", patient_id: "p2" }] });
  fake.script("guardians", "select", { data: [] }, { data: [{ id: "g2", full_name: "Ana", phone: null, is_financial: true }] });
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.deepEqual(await res.json(), { sent: 0, failed: 2 });
  assert.equal(callsOf("sendWhatsApp").length, 0);
  assert.equal(fake.of("messages").length, 0);
  assert.equal(fake.of("absence_alerts", "update").length, 0);
});

test("absence: envio com sucesso (sem template) manda texto livre, grava a mensagem e marca o alerta como notificado", async () => {
  scriptAbsence({ lastAbsence: "2026-09-10T17:30:00Z" });
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.deepEqual(await res.json(), { sent: 1, failed: 0 });

  const send = callsOf("sendWhatsApp")[0].args[0] as Record<string, unknown>;
  assert.equal(send.to, "+5511999990000");
  assert.equal(send.message, "Notamos 3 falta(s) recente(s). Se está difícil manter os horários, responda esta mensagem — a gente ajuda a reorganizar a agenda.");
  assert.equal("contentSid" in send, false);
  assert.deepEqual(callsOf("getWhatsAppTemplateForCategory")[0].args, ["falta"]);

  assert.deepEqual(fake.of("guardians", "select")[0].filters, [["eq", "patient_id", "p1"]]);
  assert.deepEqual(fake.of("messages", "insert")[0].payload, {
    patient_id: "p1",
    guardian_id: "g1",
    sender_type: "system",
    channel: "whatsapp",
    direction: "outbound",
    template_key: "aviso_faltas",
    body: send.message,
    sent_at: NOW.toISOString(),
    twilio_sid: "SM_OUT",
    delivery_status: "sent",
  });
  const upd = fake.of("absence_alerts", "update")[0];
  assert.deepEqual(upd.payload, { status: "notificado", notified_at: NOW.toISOString() });
  assert.deepEqual(upd.filters, [["eq", "id", "al1"]]);
  // a mensagem e gravada antes de marcar o alerta
  assert.ok(fake.calls.indexOf(fake.of("messages", "insert")[0]) < fake.calls.indexOf(upd));
});

test("absence: com template usa contentSid e variaveis com nomes, data e hora no fuso da clinica", async () => {
  scriptAbsence({ lastAbsence: "2026-09-10T17:30:00Z" });
  state.impl.getWhatsAppTemplateForCategory = () => "HX_FALTA";
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  await POST(cronRequest(ABSENCE));
  const send = callsOf("sendWhatsApp")[0].args[0] as Record<string, unknown>;
  assert.equal(send.contentSid, "HX_FALTA");
  assert.deepEqual(send.contentVariables, { "1": "Maria", "2": "Joao", "3": "10/09", "4": "14:30", "5": "Recepção" });
});

test("absence: sem falta registrada ou sem nomes cai nos textos padrao", async () => {
  scriptAbsence({ lastAbsence: null, patientName: null, guardians: [{ id: "g1", full_name: "   ", phone: "+55119", is_financial: true }] });
  state.impl.getWhatsAppTemplateForCategory = () => "HX";
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  await POST(cronRequest(ABSENCE));
  const send = callsOf("sendWhatsApp")[0].args[0] as { contentVariables: Record<string, string> };
  assert.deepEqual(send.contentVariables, { "1": "responsável", "2": "seu(sua) filho(a)", "3": "recentemente", "4": "horário agendado", "5": "Recepção" });
});

test("absence: usa o responsavel financeiro; sem financeiro, o primeiro", async () => {
  scriptAbsence({ guardians: [{ id: "g1", full_name: "A", phone: "1", is_financial: false }, { id: "g2", full_name: "B", phone: "2", is_financial: true }] });
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  await POST(cronRequest(ABSENCE));
  assert.equal((callsOf("sendWhatsApp")[0].args[0] as { to: string }).to, "2");
  assert.equal((fake.of("messages", "insert")[0].payload as { guardian_id: string }).guardian_id, "g2");

  resetState();
  captureConsole();
  scriptAbsence({ guardians: [{ id: "g1", full_name: "A", phone: "1", is_financial: false }, { id: "g3", full_name: "C", phone: "3", is_financial: false }] });
  await POST(cronRequest(ABSENCE));
  assert.equal((callsOf("sendWhatsApp")[0].args[0] as { to: string }).to, "1");
});

test("absence: envio que falha grava a mensagem como failed (sem sent_at nem sid), nao marca o alerta e conta failed", async () => {
  scriptAbsence();
  state.impl.sendWhatsApp = async () => ({ success: false });
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.deepEqual(await res.json(), { sent: 0, failed: 1 });
  const payload = fake.of("messages", "insert")[0].payload as Record<string, unknown>;
  assert.equal(payload.delivery_status, "failed");
  assert.equal(payload.sent_at, null);
  assert.equal(payload.twilio_sid, null);
  assert.equal(fake.of("absence_alerts", "update").length, 0);
});

test("absence: excecao no meio vira 500 internal_error e os contadores se perdem (PINADO)", async () => {
  scriptAbsence();
  state.impl.sendWhatsApp = async () => {
    throw new Error("twilio caiu");
  };
  const { POST } = await import("@/app/api/twilio/absence/trigger/route");
  const res = await POST(cronRequest(ABSENCE));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
  assert.equal(fake.of("messages", "insert").length, 0);
  assert.equal(errorLogs().length, 1);
});

// ---------------------------------------------------------------- twilio/nps/trigger

const NPS = "http://x/api/twilio/nps/trigger";
const HOUR = 60 * 60 * 1000;

function scriptNps(over: { evaluations?: unknown[]; devolutivas?: unknown[]; byAppointment?: unknown[]; byMeeting?: unknown[]; guardians?: unknown[] } = {}) {
  fake.script("appointments", "select", { data: over.evaluations ?? [{ id: "ap1", patient_id: "p1", ends_at: "x" }] });
  fake.script("meetings", "select", { data: over.devolutivas ?? [] });
  fake.script("nps_surveys", "select", (call) => ({ data: call.columns === "appointment_id" ? over.byAppointment ?? [] : over.byMeeting ?? [] }));
  fake.script("guardians", "select", { data: over.guardians ?? [{ id: "g1", full_name: "Maria Souza", phone: "+5511", is_financial: true }] });
  fake.script("patients", "select", { data: { full_name: "Joao Lima" } });
}

test("nps: consulta avaliacoes realizadas e devolutivas na janela de 1h a 2h atras", async () => {
  scriptNps();
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  await POST(cronRequest(NPS));
  const start = new Date(NOW.getTime() - 2 * HOUR).toISOString();
  const end = new Date(NOW.getTime() - HOUR).toISOString();
  assert.deepEqual(fake.of("appointments", "select")[0].filters, [["eq", "is_evaluation", true], ["eq", "status", "realizada"], ["gte", "ends_at", start], ["lte", "ends_at", end]]);
  assert.deepEqual(fake.of("meetings", "select")[0].filters, [["eq", "kind", "devolutiva"], ["gte", "held_at", start], ["lte", "held_at", end]]);
});

test("nps: avaliacao elegivel cria a pesquisa pendente e envia o WhatsApp com link do portal", async () => {
  scriptNps();
  state.impl.getWhatsAppTemplateForCategory = () => "HX_NPS";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.test";
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  delete process.env.NEXT_PUBLIC_APP_URL;
  assert.deepEqual(await res.json(), { dispatched: 1 });
  assert.deepEqual(fake.of("nps_surveys", "insert")[0].payload, {
    appointment_id: "ap1",
    meeting_id: null,
    trigger_type: "evaluation",
    patient_id: "p1",
    guardian_id: "g1",
    phone_number: "+5511",
  });
  const send = callsOf("sendWhatsApp")[0].args[0] as { to: string; message: string; contentSid: string; contentVariables: Record<string, string> };
  assert.equal(send.to, "+5511");
  assert.equal(send.message, "Olá! Esta pesquisa vai direto para a direção do FaçaAmigos. Conte como foi a experiência com o espaço e a equipe no portal da família.");
  assert.equal(send.contentSid, "HX_NPS");
  assert.deepEqual(send.contentVariables, { "1": "Maria", "2": "Joao", "3": "FaçaAmigos", "4": "https://app.test/familia" });
  assert.deepEqual(callsOf("getWhatsAppTemplateForCategory")[0].args, ["nps"]);
  // grava a pesquisa antes de enviar
  assert.ok(fake.calls.indexOf(fake.of("nps_surveys", "insert")[0]) < fake.calls.indexOf(fake.of("patients", "select")[0]));
});

test("nps: sem template manda so o texto livre (sem contentSid)", async () => {
  scriptNps();
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  await POST(cronRequest(NPS));
  assert.equal("contentSid" in (callsOf("sendWhatsApp")[0].args[0] as object), false);
});

test("nps: devolutiva vira pesquisa com meeting_id; ja disparadas sao ignoradas; so consulta duplicidade dos ids existentes", async () => {
  scriptNps({
    evaluations: [{ id: "ap1", patient_id: "p1" }, { id: "ap2", patient_id: "p2" }],
    devolutivas: [{ id: "m1", patient_id: "p3" }, { id: "m2", patient_id: "p4" }],
    byAppointment: [{ appointment_id: "ap1" }],
    byMeeting: [{ meeting_id: "m2" }],
  });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.deepEqual(await res.json(), { dispatched: 2 });
  const inserts = fake.of("nps_surveys", "insert").map((c) => c.payload);
  assert.deepEqual(inserts.map((p) => (p as { patient_id: string }).patient_id), ["p2", "p3"]);
  assert.deepEqual(inserts[1], { appointment_id: null, meeting_id: "m1", trigger_type: "devolutiva", patient_id: "p3", guardian_id: "g1", phone_number: "+5511" });
  const dupChecks = fake.of("nps_surveys", "select");
  assert.deepEqual(dupChecks.map((c) => c.filters), [[["in", "appointment_id", ["ap1", "ap2"]]], [["in", "meeting_id", ["m1", "m2"]]]]);
});

test("nps: sem avaliacoes nem devolutivas nao consulta duplicidade e devolve dispatched 0", async () => {
  scriptNps({ evaluations: [] });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.deepEqual(await res.json(), { dispatched: 0 });
  assert.equal(fake.of("nps_surveys").length, 0);
});

test("nps: paciente sem responsavel e pulado (sem insert nem envio)", async () => {
  scriptNps({ guardians: [] });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.deepEqual(await res.json(), { dispatched: 0 });
  assert.equal(fake.of("nps_surveys", "insert").length, 0);
  assert.equal(callsOf("sendWhatsApp").length, 0);
});

test("nps: erro no insert da pesquisa nao envia nem conta", async () => {
  scriptNps();
  fake.script("nps_surveys", "insert", { error: { code: "23505" } });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.deepEqual(await res.json(), { dispatched: 0 });
  assert.equal(callsOf("sendWhatsApp").length, 0);
});

test("nps: PINADO: falha de envio do WhatsApp nao e conferida, a pesquisa continua contando como disparada", async () => {
  scriptNps();
  state.impl.sendWhatsApp = async () => ({ success: false });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.deepEqual(await res.json(), { dispatched: 1 });
});

test("nps: excecao vira 500 internal_error", async () => {
  fake.script("appointments", "select", () => {
    throw new Error("db");
  });
  const { POST } = await import("@/app/api/twilio/nps/trigger/route");
  const res = await POST(cronRequest(NPS));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

// ---------------------------------------------------------------- twilio/nps-mensal/trigger

const NPSM = "http://x/api/twilio/nps-mensal/trigger";

function scriptMensal(over: { patients?: unknown[]; already?: unknown[]; guardians?: unknown[] } = {}) {
  fake.script("patients", "select", { data: over.patients ?? [{ id: "p1" }, { id: "p2" }] });
  fake.script("nps_surveys", "select", { data: over.already ?? [] });
  fake.script("guardians", "select", { data: over.guardians ?? [{ id: "g1", phone: "+55", is_financial: false }] });
}

test("nps-mensal: pacientes ativos sem pesquisa do mes ganham uma pendente; devolve dispatched e periodo", async () => {
  scriptMensal({ already: [{ patient_id: "p2" }] });
  const { POST } = await import("@/app/api/twilio/nps-mensal/trigger/route");
  const res = await POST(cronRequest(NPSM));
  assert.deepEqual(await res.json(), { dispatched: 1, period: "2026-09" });
  assert.deepEqual(fake.of("patients", "select")[0].filters, [["eq", "status", "ativo"]]);
  assert.deepEqual(fake.of("nps_surveys", "select")[0].filters, [["eq", "trigger_type", "mensal"], ["eq", "period", "2026-09"], ["in", "patient_id", ["p1", "p2"]]]);
  assert.deepEqual(fake.of("nps_surveys", "insert").map((c) => c.payload), [{ patient_id: "p1", guardian_id: "g1", phone_number: "+55", trigger_type: "mensal", period: "2026-09" }]);
  assert.equal(callsOf("sendWhatsApp").length, 0);
});

test("nps-mensal: o periodo e o mes civil no fuso da clinica (01/10 02:00Z ainda e setembro)", async () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-01T02:00:00.000Z") });
  scriptMensal();
  const { POST } = await import("@/app/api/twilio/nps-mensal/trigger/route");
  const res = await POST(cronRequest(NPSM));
  assert.equal((await res.json()).period, "2026-09");
});

test("nps-mensal: sem pacientes ativos devolve so {dispatched:0} (PINADO: sem o campo period) e nao consulta pesquisas", async () => {
  scriptMensal({ patients: [] });
  const { POST } = await import("@/app/api/twilio/nps-mensal/trigger/route");
  const res = await POST(cronRequest(NPSM));
  assert.deepEqual(await res.json(), { dispatched: 0 });
  assert.equal(fake.of("nps_surveys").length, 0);
});

test("nps-mensal: paciente sem responsavel e pulado; erro no insert nao conta; todos ja disparados nao inserem", async () => {
  scriptMensal({ guardians: [] });
  const { POST } = await import("@/app/api/twilio/nps-mensal/trigger/route");
  let res = await POST(cronRequest(NPSM));
  assert.deepEqual(await res.json(), { dispatched: 0, period: "2026-09" });
  assert.equal(fake.of("nps_surveys", "insert").length, 0);

  resetState();
  captureConsole();
  scriptMensal();
  fake.script("nps_surveys", "insert", { error: { code: "23505" } }, { data: null });
  res = await POST(cronRequest(NPSM));
  assert.deepEqual(await res.json(), { dispatched: 1, period: "2026-09" });

  resetState();
  captureConsole();
  scriptMensal({ already: [{ patient_id: "p1" }, { patient_id: "p2" }] });
  res = await POST(cronRequest(NPSM));
  assert.deepEqual(await res.json(), { dispatched: 0, period: "2026-09" });
  assert.equal(fake.of("guardians").length, 0);
});

test("nps-mensal: excecao vira 500 internal_error", async () => {
  fake.script("patients", "select", () => {
    throw new Error("db");
  });
  const { POST } = await import("@/app/api/twilio/nps-mensal/trigger/route");
  const res = await POST(cronRequest(NPSM));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

// ---------------------------------------------------------------- anamnesis-prefill

test("anamnesis-prefill: DESATIVADO, responde sem fazer nada (PINADO)", async () => {
  const { POST } = await import("@/app/api/twilio/anamnesis-prefill/trigger/route");
  const res = await POST(cronRequest("http://x/api/twilio/anamnesis-prefill/trigger"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 0, failed: 0, disabled: true });
  assert.equal(state.calls.length, 0);
  assert.equal(state.adminCreated, 0);
});

// ---------------------------------------------------------------- evaluation-offers/tick, wave, digest

test("evaluation-offers/tick: devolve o resultado do tick; erro vira 500 internal_error", async () => {
  state.impl.tickEvaluationOffers = async () => ({ reminded: 2, expired: 1 });
  const { POST } = await import("@/app/api/twilio/evaluation-offers/tick/route");
  const res = await POST(cronRequest("http://x/t"));
  assert.deepEqual(await res.json(), { reminded: 2, expired: 1 });
  state.impl.tickEvaluationOffers = async () => {
    throw new Error("x");
  };
  const bad = await POST(cronRequest("http://x/t"));
  assert.equal(bad.status, 500);
  assert.deepEqual(await bad.json(), { error: "internal_error" });
});

test("evaluation-offers/wave: sem ?dry roda de verdade e repassa o resultado inteiro", async () => {
  state.impl.runEvaluationOfferWave = async () => ({ status: "sent", sent: 3 });
  const { POST } = await import("@/app/api/twilio/evaluation-offers/wave/route");
  const res = await POST(cronRequest("http://x/w"));
  assert.deepEqual(await res.json(), { status: "sent", sent: 3 });
  assert.deepEqual(callsOf("runEvaluationOfferWave")[0].args, [{ dryRun: false }]);
});

test("evaluation-offers/wave: so ?dry=1 liga o dry-run; dry=0, dry=true e dry= rodam de verdade", async () => {
  const { POST } = await import("@/app/api/twilio/evaluation-offers/wave/route");
  for (const q of ["dry=0", "dry=true", "dry="]) await POST(cronRequest(`http://x/w?${q}`));
  await POST(cronRequest("http://x/w?dry=1"));
  assert.deepEqual(callsOf("runEvaluationOfferWave").map((c) => (c.args[0] as { dryRun: boolean }).dryRun), [false, false, false, true]);
});

test("evaluation-offers/wave: dry-run devolve so contagem e nomes (sem outros dados da crianca)", async () => {
  state.impl.runEvaluationOfferWave = async () => ({
    status: "dry_run",
    candidates: [{ patientName: "Ana", phone: "+55 SECRETO", patientId: "p1" }, { patientName: "Beto", phone: "+55 2" }],
  });
  const { POST } = await import("@/app/api/twilio/evaluation-offers/wave/route");
  const res = await POST(cronRequest("http://x/w?dry=1"));
  assert.deepEqual(await res.json(), { status: "dry_run", total: 2, patients: ["Ana", "Beto"] });
});

test("evaluation-offers/wave: erro vira 500 internal_error", async () => {
  state.impl.runEvaluationOfferWave = async () => {
    throw new Error("x");
  };
  const { POST } = await import("@/app/api/twilio/evaluation-offers/wave/route");
  const res = await POST(cronRequest("http://x/w"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

test("evaluation-offers/digest: sucesso 200; result.error vira 502 com o corpo; excecao vira 500", async () => {
  const { POST } = await import("@/app/api/twilio/evaluation-offers/digest/route");
  state.impl.sendPendingOkDigest = async () => ({ sent: 2 });
  let res = await POST(cronRequest("http://x/d"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 2 });
  state.impl.sendPendingOkDigest = async () => ({ sent: 0, error: "twilio 63016" });
  res = await POST(cronRequest("http://x/d"));
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { sent: 0, error: "twilio 63016" });
  state.impl.sendPendingOkDigest = async () => {
    throw new Error("x");
  };
  res = await POST(cronRequest("http://x/d"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

// ---------------------------------------------------------------- evaluator-digest, handoff-resume, portal-invites

test("evaluator-digest: falhas viram 502 com o corpo; sem falhas 200; excecao 500", async () => {
  const { POST } = await import("@/app/api/twilio/evaluator-digest/route");
  state.impl.sendEvaluatorDailyDigest = async () => ({ sent: 3, failed: [] });
  let res = await POST(cronRequest("http://x/e"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 3, failed: [] });
  state.impl.sendEvaluatorDailyDigest = async () => ({ sent: 2, failed: ["a@x.com"] });
  res = await POST(cronRequest("http://x/e"));
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { sent: 2, failed: ["a@x.com"] });
  state.impl.sendEvaluatorDailyDigest = async () => {
    throw new Error("x");
  };
  res = await POST(cronRequest("http://x/e"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

test("handoff-resume: devolve o resultado do tick; excecao vira 500 tick_failed", async () => {
  const { POST } = await import("@/app/api/twilio/handoff-resume/route");
  state.impl.runHandoffResumeTick = async () => ({ offered: 2, alerted: 1 });
  let res = await POST(cronRequest("http://x/h"));
  assert.deepEqual(await res.json(), { offered: 2, alerted: 1 });
  state.impl.runHandoffResumeTick = async () => {
    throw new Error("x");
  };
  res = await POST(cronRequest("http://x/h"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "tick_failed" });
});

test("portal-invites/tick: ?dry=1 conta sem enviar; sem dry envia; excecao vira 500 internal_error", async () => {
  const { POST } = await import("@/app/api/twilio/portal-invites/tick/route");
  state.impl.runPortalInviteTick = async (o: { dryRun: boolean }) => ({ dry: o.dryRun });
  let res = await POST(cronRequest("http://x/p?dry=1"));
  assert.deepEqual(await res.json(), { dry: true });
  res = await POST(cronRequest("http://x/p"));
  assert.deepEqual(await res.json(), { dry: false });
  state.impl.runPortalInviteTick = async () => {
    throw new Error("x");
  };
  res = await POST(cronRequest("http://x/p"));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "internal_error" });
});

// ---------------------------------------------------------------- twilio/inbound-retry

const RETRY = "http://x/api/twilio/inbound-retry";
const MIN = 60 * 1000;
const payloadOf = (sid: string) => ({ from: "+5511", to: "+55", body: sid, messageSid: sid });

test("inbound-retry: consulta so pendentes com tentativas abaixo do maximo e com mais de 1 min, em lotes de 10 por ordem de chegada", async () => {
  const { POST } = await import("@/app/api/twilio/inbound-retry/route");
  const res = await POST(cronRequest(RETRY));
  assert.deepEqual(await res.json(), { done: 0, failed: 0, expired: 0 });
  const q = fake.of("twilio_inbound_queue", "select")[0];
  assert.equal(q.columns, "message_sid, payload, received_at");
  assert.deepEqual(q.filters, [
    ["eq", "status", "pending"],
    ["lt", "attempts", 5],
    ["lt", "received_at", new Date(NOW.getTime() - MIN).toISOString()],
    ["order", "received_at", { ascending: true }],
    ["limit", 10],
  ]);
});

test("inbound-retry: erro na consulta responde 500 query_failed", async () => {
  fake.script("twilio_inbound_queue", "select", { error: { message: "x" } });
  const { POST } = await import("@/app/api/twilio/inbound-retry/route");
  const res = await POST(cronRequest(RETRY));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "query_failed" });
  assert.equal(callsOf("processInboundTwilioMessage").length, 0);
});

test("inbound-retry: reprocessa o payload e so depois marca done", async () => {
  const row = { message_sid: "SM1", payload: payloadOf("SM1"), received_at: new Date(NOW.getTime() - 5 * MIN).toISOString() };
  fake.script("twilio_inbound_queue", "select", { data: [row] });
  const { POST } = await import("@/app/api/twilio/inbound-retry/route");
  const res = await POST(cronRequest(RETRY));
  assert.deepEqual(await res.json(), { done: 1, failed: 0, expired: 0 });
  assert.deepEqual(state.calls.map((c) => c.name), ["processInboundTwilioMessage", "markInbound"]);
  assert.deepEqual(callsOf("processInboundTwilioMessage")[0].args, [row.payload]);
  assert.deepEqual(callsOf("markInbound")[0].args, ["SM1", "done"]);
});

test("inbound-retry: falha de processamento volta para pending com o erro e a fila segue para a proxima linha", async () => {
  const at = new Date(NOW.getTime() - 5 * MIN).toISOString();
  fake.script("twilio_inbound_queue", "select", { data: [{ message_sid: "SM1", payload: payloadOf("SM1"), received_at: at }, { message_sid: "SM2", payload: payloadOf("SM2"), received_at: at }] });
  const boom = new Error("gemini fora");
  state.impl.processInboundTwilioMessage = async (p: { messageSid: string }) => {
    if (p.messageSid === "SM1") throw boom;
  };
  const { POST } = await import("@/app/api/twilio/inbound-retry/route");
  const res = await POST(cronRequest(RETRY));
  assert.deepEqual(await res.json(), { done: 1, failed: 1, expired: 0 });
  assert.deepEqual(callsOf("markInbound").map((c) => c.args.slice(0, 2)), [["SM1", "pending"], ["SM2", "done"]]);
  assert.equal(callsOf("markInbound")[0].args[2], boom);
});

test("inbound-retry: mensagem com mais de 20h expira (failed + motivo) sem ser processada; exatamente 20h ainda processa", async () => {
  const old = new Date(NOW.getTime() - 20 * 60 * MIN - 1).toISOString();
  const edge = new Date(NOW.getTime() - 20 * 60 * MIN).toISOString();
  fake.script("twilio_inbound_queue", "select", { data: [{ message_sid: "OLD", payload: payloadOf("OLD"), received_at: old }, { message_sid: "EDGE", payload: payloadOf("EDGE"), received_at: edge }] });
  const { POST } = await import("@/app/api/twilio/inbound-retry/route");
  const res = await POST(cronRequest(RETRY));
  assert.deepEqual(await res.json(), { done: 1, failed: 0, expired: 1 });
  const upd = fake.of("twilio_inbound_queue", "update")[0];
  assert.deepEqual(upd.payload, { status: "failed", last_error: "expirada: fora da janela de resposta" });
  assert.deepEqual(upd.filters, [["eq", "message_sid", "OLD"]]);
  assert.deepEqual(callsOf("processInboundTwilioMessage").map((c) => (c.args[0] as { messageSid: string }).messageSid), ["EDGE"]);
  assert.deepEqual(callsOf("markInbound").map((c) => c.args[0]), ["EDGE"]);
});

test("inbound-retry com a Meta ativa: descarta a copia que ja veio pela Meta e responde a que so veio pela Twilio", async () => {
  process.env.WHATSAPP_PROVIDER = "meta";
  try {
    const at = new Date(NOW.getTime() - 5 * MIN).toISOString();
    const payload = { from: "whatsapp:+559188887777", to: "whatsapp:+55", body: "Oi", messageSid: "SM1" };
    const { POST } = await import("@/app/api/twilio/inbound-retry/route");
    for (const [metaBody, processed] of [["Oi", 0], ["Outra", 1]] as const) {
      state.calls.length = 0;
      fake.reset();
      fake.script("twilio_inbound_queue", "select", { data: [{ message_sid: "SM1", payload, received_at: at }] }, { data: [{ payload: { ...payload, body: metaBody, messageSid: "wamid.1" } }] });
      assert.deepEqual(await (await POST(cronRequest(RETRY))).json(), { done: 1, failed: 0, expired: 0 });
      assert.equal(callsOf("processInboundTwilioMessage").length, processed);
      assert.deepEqual(callsOf("markInbound")[0].args, ["SM1", "done"]);
    }
    state.calls.length = 0;
    fake.reset();
    fake.script("twilio_inbound_queue", "select", { data: [{ message_sid: "SM1", payload, received_at: at }] }, { error: { message: "x" } });
    assert.deepEqual(await (await POST(cronRequest(RETRY))).json(), { done: 0, failed: 1, expired: 0 });
    assert.equal(callsOf("processInboundTwilioMessage").length, 0);
  } finally {
    delete process.env.WHATSAPP_PROVIDER;
  }
});
