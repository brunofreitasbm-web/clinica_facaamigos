// Resultado do robo do portal: parser de corpo (formData),
// status HTTP exato em cada caminho e o que e gravado.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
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

const errorLogs = () => state.logs.filter((l) => l[0] === "error");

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
