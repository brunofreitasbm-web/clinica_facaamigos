// Rotas de voz do Twilio (twiml e status) e o resultado do robo do portal: parsers de corpo (formData),
// status HTTP exato em cada caminho e o que e gravado.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMocks, state, callsOf, resetState, fake, captureConsole, restoreConsole } from "../helpers/crons-webhooks-mocks.ts";

installMocks();

const NOW = new Date("2026-09-15T15:00:00.000Z");

beforeEach(() => {
  resetState();
  captureConsole();
  mock.timers.enable({ apis: ["Date"], now: NOW });
});
afterEach(() => {
  mock.timers.reset();
  restoreConsole();
});
after(() => mock.reset());

const FORM = "application/x-www-form-urlencoded";
const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const post = (url: string, body: string, contentType: string | null = FORM) =>
  new NextRequest(url, { method: "POST", body, headers: contentType ? { "content-type": contentType } : {} });
const errorLogs = () => state.logs.filter((l) => l[0] === "error");

// ---------------------------------------------------------------- voice/twiml

test("twiml GET: valida a assinatura com dicionario vazio e devolve o TwiML falado em pt-BR", async () => {
  const { GET } = await import("@/app/api/twilio/voice/twiml/route");
  const res = await GET(new NextRequest("http://x/api/twilio/voice/twiml?patientName=Joao&time=14h30"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/xml");
  assert.equal(
    await res.text(),
    `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="pt-BR" voice="Polly.Camila-Neural">MSG[Joao|14h30]</Say></Response>`,
  );
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], {});
  assert.deepEqual(callsOf("buildEmergencyMessage")[0].args, ["Joao", "14h30"]);
});

test("twiml: parametros ausentes viram string vazia; a mensagem e escapada para XML", async () => {
  const { GET } = await import("@/app/api/twilio/voice/twiml/route");
  await GET(new NextRequest("http://x/api/twilio/voice/twiml"));
  assert.deepEqual(callsOf("buildEmergencyMessage")[0].args, ["", ""]);

  state.impl.buildEmergencyMessage = () => `A&B <c> "d" 'e'`;
  const res = await GET(new NextRequest("http://x/api/twilio/voice/twiml"));
  assert.ok((await res.text()).includes("A&amp;B &lt;c&gt; &quot;d&quot; &apos;e&apos;"));
});

test("twiml: assinatura invalida responde 403 'Assinatura inválida.' sem montar mensagem (GET e POST)", async () => {
  state.impl.isValidTwilioSignature = () => false;
  const { GET, POST } = await import("@/app/api/twilio/voice/twiml/route");
  let res = await GET(new NextRequest("http://x/api/twilio/voice/twiml?patientName=A"));
  assert.equal(res.status, 403);
  assert.equal(await res.text(), "Assinatura inválida.");
  res = await POST(post("http://x/api/twilio/voice/twiml", form({ CallSid: "CA1" })));
  assert.equal(res.status, 403);
  assert.equal(callsOf("buildEmergencyMessage").length, 0);
});

test("twiml POST: assina com os campos do formulario e le nome/horario da query", async () => {
  const { POST } = await import("@/app/api/twilio/voice/twiml/route");
  const res = await POST(post("http://x/api/twilio/voice/twiml?patientName=Ana&time=9h", form({ CallSid: "CA1", To: "+55" })));
  assert.equal(res.status, 200);
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], { CallSid: "CA1", To: "+55" });
  assert.deepEqual(callsOf("buildEmergencyMessage")[0].args, ["Ana", "9h"]);
});

test("twiml POST: corpo que nao e formulario rejeita a promessa (PINADO: sem try/catch, o Next responde 500)", async () => {
  const { POST } = await import("@/app/api/twilio/voice/twiml/route");
  await assert.rejects(() => POST(post("http://x/api/twilio/voice/twiml", "{}", "application/json")));
  assert.equal(callsOf("isValidTwilioSignature").length, 0);
});

// ---------------------------------------------------------------- voice/status

const VSTATUS = "http://x/api/twilio/voice/status?logId=log1&patientName=Joao&time=14h";
const logRow = (over: Record<string, unknown> = {}) => ({ id: "log1", phone_number: "+5511999", attempt_number: 1, fallback_sent: false, ...over });

test("voice status: sem logId responde 200 vazio ANTES de validar assinatura (PINADO) e nao toca no banco", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post("http://x/api/twilio/voice/status", form({ CallStatus: "failed" })));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "");
  assert.equal(callsOf("isValidTwilioSignature").length, 0);
  assert.equal(state.adminCreated, 0);
  assert.ok(errorLogs().some((l) => String(l[1]).includes("logId ausente")));
});

test("voice status: assinatura invalida responde 403 vazio e nao consulta o log", async () => {
  state.impl.isValidTwilioSignature = () => false;
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post(VSTATUS, form({ CallStatus: "completed" })));
  assert.equal(res.status, 403);
  assert.equal(await res.text(), "");
  assert.deepEqual(callsOf("isValidTwilioSignature")[0].args[1], { CallStatus: "completed" });
  assert.equal(fake.calls.length, 0);
});

test("voice status: log inexistente ou erro de leitura responde 200 vazio sem atualizar", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  let res = await POST(post(VSTATUS, form({ CallStatus: "failed" })));
  assert.equal(res.status, 200);
  fake.reset();
  fake.script("voice_emergency_logs", "select", { data: logRow(), error: { message: "x" } });
  res = await POST(post(VSTATUS, form({ CallStatus: "failed" })));
  assert.equal(res.status, 200);
  assert.equal(fake.of("voice_emergency_logs", "update").length, 0);
  assert.equal(callsOf("createEmergencyVoiceCall").length, 0);
});

test("voice status: chamada completada grava status e call_sid sem rediscar nem mandar fallback", async () => {
  fake.script("voice_emergency_logs", "select", { data: logRow() });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post(VSTATUS, form({ CallStatus: "completed", CallSid: "CA77" })));
  assert.equal(res.status, 200);
  const sel = fake.of("voice_emergency_logs", "select")[0];
  assert.equal(sel.columns, "id, phone_number, attempt_number, fallback_sent");
  assert.deepEqual(sel.filters, [["eq", "id", "log1"]]);
  const updates = fake.of("voice_emergency_logs", "update");
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].payload, { call_status: "completed", call_sid: "CA77", updated_at: NOW.toISOString() });
  assert.deepEqual(updates[0].filters, [["eq", "id", "log1"]]);
  assert.equal(callsOf("createEmergencyVoiceCall").length, 0);
  assert.equal(callsOf("sendEmergencyFallback").length, 0);
});

test("voice status: mapeia o CallStatus do Twilio para o CHECK da tabela (outros viram ringing)", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const cases: [string, string][] = [
    ["completed", "completed"],
    ["answered", "completed"],
    ["queued", "ringing"],
    ["initiated", "ringing"],
    ["ringing", "ringing"],
    ["in-progress", "ringing"],
    ["canceled", "ringing"],
    ["", "ringing"],
  ];
  for (const [incoming, mapped] of cases) {
    fake.reset();
    fake.script("voice_emergency_logs", "select", { data: logRow() });
    await POST(post(VSTATUS, form(incoming ? { CallStatus: incoming } : {})));
    assert.equal((fake.of("voice_emergency_logs", "update")[0].payload as { call_status: string }).call_status, mapped, incoming || "(vazio)");
  }
});

test("voice status: sem CallSid o call_sid vai undefined (nao apaga o anterior)", async () => {
  fake.script("voice_emergency_logs", "select", { data: logRow() });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  await POST(post(VSTATUS, form({ CallStatus: "completed" })));
  const payload = fake.of("voice_emergency_logs", "update")[0].payload as Record<string, unknown>;
  assert.equal(payload.call_sid, undefined);
});

test("voice status: no-answer na 1a tentativa incrementa a tentativa, redisca e guarda o novo call_sid, nessa ordem", async () => {
  fake.script("voice_emergency_logs", "select", { data: logRow({ attempt_number: 1 }) });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post(VSTATUS, form({ CallStatus: "no-answer", CallSid: "CA_OLD" })));
  assert.equal(res.status, 200);
  const updates = fake.of("voice_emergency_logs", "update").map((c) => c.payload as Record<string, unknown>);
  assert.equal(updates.length, 3);
  assert.equal(updates[0].call_status, "no-answer");
  assert.deepEqual(updates[1], { attempt_number: 2, updated_at: NOW.toISOString() });
  assert.deepEqual(updates[2], { call_sid: "CA_NEW", updated_at: NOW.toISOString() });
  assert.deepEqual(callsOf("createEmergencyVoiceCall")[0].args, [{ to: "+5511999", logId: "log1", patientName: "Joao", time: "14h" }]);
  assert.equal(callsOf("sendEmergencyFallback").length, 0);
  // incrementa antes de discar, e guarda o sid depois
  const order = fake.calls.filter((c) => c.op === "update").map((c) => c.payload);
  assert.equal(order[1], updates[1]);
});

test("voice status: busy e failed tambem rediscam; rediscagem sem sucesso (ou sem callSid) nao grava call_sid", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  for (const status of ["busy", "failed"]) {
    fake.reset();
    state.calls.length = 0;
    fake.script("voice_emergency_logs", "select", { data: logRow() });
    await POST(post(VSTATUS, form({ CallStatus: status })));
    assert.equal(callsOf("createEmergencyVoiceCall").length, 1, status);
  }
  for (const result of [{ success: false }, { success: true }]) {
    fake.reset();
    fake.script("voice_emergency_logs", "select", { data: logRow() });
    state.impl.createEmergencyVoiceCall = async () => result;
    await POST(post(VSTATUS, form({ CallStatus: "no-answer" })));
    assert.equal(fake.of("voice_emergency_logs", "update").length, 2, JSON.stringify(result));
  }
});

test("voice status: na tentativa maxima (2) manda o fallback uma vez e marca fallback_sent; sem rediscar", async () => {
  fake.script("voice_emergency_logs", "select", { data: logRow({ attempt_number: 2 }) });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  await POST(post(VSTATUS, form({ CallStatus: "no-answer" })));
  assert.equal(callsOf("createEmergencyVoiceCall").length, 0);
  assert.deepEqual(callsOf("sendEmergencyFallback")[0].args, [{ to: "+5511999", patientName: "Joao", time: "14h" }]);
  const updates = fake.of("voice_emergency_logs", "update").map((c) => c.payload as Record<string, unknown>);
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[1], { fallback_sent: true, updated_at: NOW.toISOString() });
  assert.deepEqual(state.calls.map((c) => c.name), ["isValidTwilioSignature", "sendEmergencyFallback"]);
});

test("voice status: fallback ja enviado nao repete; tentativa acima do maximo tambem cai no fallback", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  fake.script("voice_emergency_logs", "select", { data: logRow({ attempt_number: 2, fallback_sent: true }) });
  await POST(post(VSTATUS, form({ CallStatus: "failed" })));
  assert.equal(callsOf("sendEmergencyFallback").length, 0);
  assert.equal(fake.of("voice_emergency_logs", "update").length, 1);

  fake.reset();
  fake.script("voice_emergency_logs", "select", { data: logRow({ attempt_number: 5 }) });
  await POST(post(VSTATUS, form({ CallStatus: "busy" })));
  assert.equal(callsOf("sendEmergencyFallback").length, 1);
});

test("voice status: completed na ultima tentativa nao dispara fallback", async () => {
  fake.script("voice_emergency_logs", "select", { data: logRow({ attempt_number: 2 }) });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  await POST(post(VSTATUS, form({ CallStatus: "completed" })));
  assert.equal(callsOf("sendEmergencyFallback").length, 0);
});

test("voice status: qualquer excecao responde 200 vazio e loga (PINADO: o Twilio nunca reentrega)", async () => {
  fake.script("voice_emergency_logs", "select", () => {
    throw new Error("db");
  });
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post(VSTATUS, form({ CallStatus: "failed" })));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "");
  assert.equal(errorLogs().length, 1);
});

test("voice status: corpo que nao e formulario tambem cai no catch e responde 200", async () => {
  const { POST } = await import("@/app/api/twilio/voice/status/route");
  const res = await POST(post(VSTATUS, "{}", "application/json"));
  assert.equal(res.status, 200);
  assert.equal(callsOf("isValidTwilioSignature").length, 0);
});

// ---------------------------------------------------------------- portal-robot/result

const RESULT = "http://x/api/portal-robot/result";
const job = (over: Record<string, unknown> = {}) => ({ id: "job1", status: "confirmado", mode: "autorizar", ...over });

function robotForm(fields: Record<string, string | File>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request(RESULT, { method: "POST", body: fd });
}

function scriptJob(j: Record<string, unknown> | null) {
  state.impl.loadAgentJob = async () => j;
}

test("result: sem autenticacao do agente responde 401 e nao le o corpo", async () => {
  state.impl.authenticateAgent = async () => null;
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "enviado" }));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "unauthorized" });
  assert.equal(callsOf("loadAgentJob").length, 0);
});

test("result: corpo que nao e formulario responde 400 invalid_form", async () => {
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(new Request(RESULT, { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "invalid_form" });
});

test("result: pedido inexistente responde 404; o job_id vai ao loader com admin e agente", async () => {
  scriptJob(null);
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "nada", outcome: "enviado" }));
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "not_found" });
  const args = callsOf("loadAgentJob")[0].args;
  assert.equal(args[0], fake.client);
  assert.deepEqual(args[1], { id: "agent-1" });
  assert.equal(args[2], "nada");
});

test("result: outcome fora da lista responde 400 invalid_outcome (so depois de achar o pedido)", async () => {
  scriptJob(job());
  const { POST } = await import("@/app/api/portal-robot/result/route");
  for (const outcome of ["", "ok", "ENVIADO", "cancelado"]) {
    const res = await POST(robotForm({ job_id: "job1", outcome }));
    assert.equal(res.status, 400, outcome);
    assert.deepEqual(await res.json(), { error: "invalid_outcome" });
  }
  scriptJob(null);
  assert.equal((await POST(robotForm({ job_id: "x", outcome: "ok" }))).status, 404);
});

test("result: transicao invalida responde 409 com o status atual (enviado so a partir de confirmado)", async () => {
  scriptJob(job({ status: "em_andamento" }));
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "enviado" }));
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: "invalid_transition", status: "em_andamento" });
  assert.equal(fake.of("portal_robot_jobs").length, 0);

  scriptJob(job({ mode: "simular" }));
  const res2 = await POST(robotForm({ job_id: "job1", outcome: "enviado" }));
  assert.equal(res2.status, 409);
});

test("result: enviado grava o resultado, so atualiza se o status nao mudou, marca a guia e revalida as duas telas", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "enviado", portal_status: "  Autorizada ", guide_number: "123456", message: "ok" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "enviado" });
  const upd = fake.of("portal_robot_jobs", "update")[0];
  assert.deepEqual(upd.payload, {
    status: "enviado",
    result: { portal_status: "Autorizada", guide_number: "123456", message: "ok" },
    error: null,
    finished_at: NOW.toISOString(),
  });
  assert.deepEqual(upd.filters, [["eq", "id", "job1"], ["eq", "status", "confirmado"]]);
  assert.equal(upd.terminal, "maybeSingle");
  assert.deepEqual(callsOf("markDraftGuideSentByRobot")[0].args, [fake.client, job()]);
  assert.deepEqual(callsOf("revalidatePath").map((c) => c.args[0]), ["/recepcao/fila", "/recepcao/pacientes/pendencias"]);
});

test("result: textos em branco viram null e sao cortados em 200/60/1000 caracteres", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  await POST(robotForm({ job_id: "job1", outcome: "enviado", portal_status: "   ", guide_number: "9".repeat(80), message: "m".repeat(1500) }));
  const result = (fake.of("portal_robot_jobs", "update")[0].payload as { result: Record<string, string | null> }).result;
  assert.equal(result.portal_status, null);
  assert.equal(result.guide_number!.length, 60);
  assert.equal(result.message!.length, 1000);

  fake.reset();
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  await POST(robotForm({ job_id: "job1", outcome: "enviado", portal_status: "p".repeat(300) }));
  const r2 = (fake.of("portal_robot_jobs", "update")[0].payload as { result: Record<string, string | null> }).result;
  assert.equal(r2.portal_status!.length, 200);
  assert.equal(r2.guide_number, null);
});

test("result: verificar guarda a mensagem como erro, revalida mas NAO marca a guia como enviada", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "verificar", message: "nao li o retorno" }));
  assert.deepEqual(await res.json(), { status: "verificar" });
  const payload = fake.of("portal_robot_jobs", "update")[0].payload as Record<string, unknown>;
  assert.equal(payload.error, "nao li o retorno");
  assert.equal(callsOf("markDraftGuideSentByRobot").length, 0);
  assert.equal(callsOf("revalidatePath").length, 2);
});

test("result: erro (em andamento) guarda a mensagem como erro; simulado (modo simular) nao grava erro", async () => {
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  scriptJob(job({ status: "em_andamento", mode: "autorizar" }));
  await POST(robotForm({ job_id: "job1", outcome: "erro", message: "portal fora" }));
  assert.equal((fake.of("portal_robot_jobs", "update")[0].payload as { error: unknown }).error, "portal fora");

  fake.reset();
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  scriptJob(job({ status: "em_andamento", mode: "simular" }));
  const res = await POST(robotForm({ job_id: "job1", outcome: "simulado", message: "resumo" }));
  assert.deepEqual(await res.json(), { status: "simulado" });
  assert.equal((fake.of("portal_robot_jobs", "update")[0].payload as { error: unknown }).error, null);
});

test("result: pedido cancelado pela recepcao continua cancelado (so guarda resultado e print), sem marcar guia", async () => {
  scriptJob(job({ status: "cancelado" }));
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "erro", message: "cancelado no meio" }));
  assert.deepEqual(await res.json(), { status: "cancelado" });
  const upd = fake.of("portal_robot_jobs", "update")[0];
  assert.equal((upd.payload as { status: string }).status, "cancelado");
  assert.equal((upd.payload as { error: string }).error, "cancelado no meio");
  assert.deepEqual(upd.filters, [["eq", "id", "job1"], ["eq", "status", "cancelado"]]);
  assert.equal(callsOf("markDraftGuideSentByRobot").length, 0);
});

test("result: o print so e enviado ao storage quando e arquivo; o caminho salvo entra no update", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  state.impl.saveScreenshot = async (_a: unknown, _j: unknown, file: File | null) => (file ? "robo/job1.png" : null);
  const { POST } = await import("@/app/api/portal-robot/result/route");
  await POST(robotForm({ job_id: "job1", outcome: "enviado", screenshot: new File(["x"], "tela.png", { type: "image/png" }) }));
  const shot = callsOf("saveScreenshot")[0].args[2];
  assert.ok(shot instanceof File);
  assert.equal((fake.of("portal_robot_jobs", "update")[0].payload as { screenshot_path: string }).screenshot_path, "robo/job1.png");

  fake.reset();
  fake.script("portal_robot_jobs", "update", { data: { id: "job1" } });
  await POST(robotForm({ job_id: "job1", outcome: "enviado", screenshot: "texto, nao arquivo" }));
  assert.equal(callsOf("saveScreenshot")[1].args[2], null);
  assert.equal("screenshot_path" in (fake.of("portal_robot_jobs", "update")[0].payload as object), false);
});

test("result: conflito (outro processo mudou o status) responde 409 conflict, sem marcar guia nem revalidar", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: null });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "enviado" }));
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: "conflict" });
  assert.equal(callsOf("markDraftGuideSentByRobot").length, 0);
  assert.equal(callsOf("revalidatePath").length, 0);
  assert.equal(errorLogs().length, 0);
});

test("result: erro de banco no update tambem e 409 conflict, mas loga", async () => {
  scriptJob(job());
  fake.script("portal_robot_jobs", "update", { data: null, error: { message: "db" } });
  const { POST } = await import("@/app/api/portal-robot/result/route");
  const res = await POST(robotForm({ job_id: "job1", outcome: "enviado" }));
  assert.equal(res.status, 409);
  assert.equal(errorLogs().length, 1);
  assert.equal(callsOf("markDraftGuideSentByRobot").length, 0);
});
