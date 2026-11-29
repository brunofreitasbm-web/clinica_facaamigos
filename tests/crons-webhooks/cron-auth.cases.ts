// Preambulo de autorizacao das 14 rotas de cron: x-cron-secret + isValidCronSecret + 401 {error:"unauthorized"}.
import { test, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installMocks, state, callsOf, resetState, fake, cronRequest, captureConsole, restoreConsole, CRON_SECRET } from "../helpers/crons-webhooks-mocks.ts";

installMocks();

type Route = {
  name: string;
  path: string;
  url: string;
  // o que prova que o trabalho da rota comecou depois da autorizacao
  worked: () => boolean;
};

const ROUTES: Route[] = [
  { name: "extractions/process", path: "@/app/api/extractions/process/route", url: "http://x/api/extractions/process", worked: () => callsOf("claimAndProcessDrafts").length === 1 },
  { name: "intake/process", path: "@/app/api/intake/process/route", url: "http://x/api/intake/process", worked: () => callsOf("claimAndProcessIntakeBatches").length === 1 },
  { name: "google-calendar/reconcile", path: "@/app/api/google-calendar/reconcile/route", url: "http://x/api/google-calendar/reconcile", worked: () => state.adminCreated === 1 },
  { name: "twilio/absence/trigger", path: "@/app/api/twilio/absence/trigger/route", url: "http://x/api/twilio/absence/trigger", worked: () => state.adminCreated === 1 },
  { name: "twilio/nps/trigger", path: "@/app/api/twilio/nps/trigger/route", url: "http://x/api/twilio/nps/trigger", worked: () => state.adminCreated === 1 },
  { name: "twilio/nps-mensal/trigger", path: "@/app/api/twilio/nps-mensal/trigger/route", url: "http://x/api/twilio/nps-mensal/trigger", worked: () => state.adminCreated === 1 },
  { name: "twilio/anamnesis-prefill/trigger", path: "@/app/api/twilio/anamnesis-prefill/trigger/route", url: "http://x/api/twilio/anamnesis-prefill/trigger", worked: () => true },
  { name: "twilio/evaluation-offers/tick", path: "@/app/api/twilio/evaluation-offers/tick/route", url: "http://x/api/twilio/evaluation-offers/tick", worked: () => callsOf("tickEvaluationOffers").length === 1 },
  { name: "twilio/evaluation-offers/wave", path: "@/app/api/twilio/evaluation-offers/wave/route", url: "http://x/api/twilio/evaluation-offers/wave", worked: () => callsOf("runEvaluationOfferWave").length === 1 },
  { name: "twilio/evaluation-offers/digest", path: "@/app/api/twilio/evaluation-offers/digest/route", url: "http://x/api/twilio/evaluation-offers/digest", worked: () => callsOf("sendPendingOkDigest").length === 1 },
  { name: "twilio/evaluator-digest", path: "@/app/api/twilio/evaluator-digest/route", url: "http://x/api/twilio/evaluator-digest", worked: () => callsOf("sendEvaluatorDailyDigest").length === 1 },
  { name: "twilio/handoff-resume", path: "@/app/api/twilio/handoff-resume/route", url: "http://x/api/twilio/handoff-resume", worked: () => callsOf("runHandoffResumeTick").length === 1 },
  { name: "twilio/inbound-retry", path: "@/app/api/twilio/inbound-retry/route", url: "http://x/api/twilio/inbound-retry", worked: () => state.adminCreated === 1 },
  { name: "twilio/portal-invites/tick", path: "@/app/api/twilio/portal-invites/tick/route", url: "http://x/api/twilio/portal-invites/tick", worked: () => callsOf("runPortalInviteTick").length === 1 },
];

const ENV_KEYS = ["CRON_SECRET", "SUPABASE_URL", "GOOGLE_CALENDAR_WEBHOOK_SECRET"];
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.CRON_SECRET = CRON_SECRET;
  process.env.SUPABASE_URL = "https://proj.supabase.co";
  process.env.GOOGLE_CALENDAR_WEBHOOK_SECRET = "wh-secret";
  resetState();
  captureConsole();
  // o reconcile e o nps leem a hora; nada aqui depende do relogio real
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-09-15T15:00:00.000Z") });
});

afterEach(() => {
  mock.timers.reset();
  restoreConsole();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

after(() => mock.reset());

test("sao 14 rotas de cron com o mesmo preambulo", () => {
  assert.equal(ROUTES.length, 14);
});

for (const route of ROUTES) {
  test(`${route.name}: sem header x-cron-secret responde 401 unauthorized e nao trabalha`, async () => {
    const { POST } = await import(route.path);
    const res = await POST(cronRequest(route.url, { secret: null }));
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "unauthorized" });
    assert.equal(state.calls.length, 0);
    assert.equal(state.adminCreated, 0);
    assert.equal(fake.calls.length, 0);
  });

  test(`${route.name}: segredo errado, vazio, com sobra ou em outra caixa responde 401`, async () => {
    const { POST } = await import(route.path);
    for (const secret of ["errado", "", `x${CRON_SECRET}`, `${CRON_SECRET}x`, CRON_SECRET.toUpperCase()]) {
      const res = await POST(cronRequest(route.url, { secret }));
      assert.equal(res.status, 401, `segredo ${JSON.stringify(secret)}`);
      assert.deepEqual(await res.json(), { error: "unauthorized" });
    }
    assert.equal(state.calls.length, 0);
    assert.equal(state.adminCreated, 0);
  });

  test(`${route.name}: sem CRON_SECRET no ambiente nenhum header passa (falha fechada)`, async () => {
    delete process.env.CRON_SECRET;
    const { POST } = await import(route.path);
    for (const secret of [CRON_SECRET, "undefined", ""]) {
      const res = await POST(cronRequest(route.url, { secret }));
      assert.equal(res.status, 401);
    }
    assert.equal(state.calls.length, 0);
    assert.equal(state.adminCreated, 0);
  });

  test(`${route.name}: segredo correto libera e o trabalho comeca (nao e 401)`, async () => {
    const { POST } = await import(route.path);
    const res = await POST(cronRequest(route.url));
    assert.notEqual(res.status, 401);
    assert.equal(route.worked(), true);
  });

  test(`${route.name}: o segredo vai no header x-cron-secret, nao na query nem no Authorization`, async () => {
    const { POST } = await import(route.path);
    const req = new NextRequest(`${route.url}?x-cron-secret=${CRON_SECRET}`, {
      method: "POST",
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    const res = await POST(req);
    assert.equal(res.status, 401);
  });
}

test("extractions/process e intake/process: GET responde status sem segredo (PINADO: GET publico, so informa que o worker esta ativo)", async () => {
  const ex = await import("@/app/api/extractions/process/route");
  const intake = await import("@/app/api/intake/process/route");
  const a = await ex.GET();
  const b = await intake.GET();
  assert.equal(a.status, 200);
  assert.deepEqual(await a.json(), { status: "Extraction worker ativo" });
  assert.equal(b.status, 200);
  assert.deepEqual(await b.json(), { status: "Insurance intake worker ativo" });
  assert.equal(state.calls.length, 0);
});

test("as demais rotas de cron so exportam POST (GET nao existe e o Next devolve 405)", async () => {
  for (const route of ROUTES.filter((r) => !/^(extractions|intake)\//.test(r.name))) {
    const mod = await import(route.path);
    assert.equal(typeof mod.POST, "function", route.name);
    assert.equal(mod.GET, undefined, route.name);
  }
});
