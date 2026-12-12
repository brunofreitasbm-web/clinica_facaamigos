// Mocks compartilhados dos testes de crons/webhooks. Chame installMocks() ANTES de importar a rota.
// Cada funcao mockada registra a chamada em state.calls e delega para state.impl[nome] (trocavel por teste).
import { mock } from "node:test";
import { NextRequest } from "next/server";
import { createFakeSupabase } from "./crons-webhooks-supabase.ts";

type Impl = (...args: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const fake = createFakeSupabase();

const defaultImpl = (): Record<string, Impl> => ({
  claimAndProcessDrafts: async () => [],
  claimAndProcessIntakeBatches: async () => [],
  sweepIntakeLeadsAwaitingDocuments: async () => 0,
  sendWhatsApp: async () => ({ success: true, messageId: "SM_OUT" }),
  getWhatsAppTemplateForCategory: () => undefined,
  tickEvaluationOffers: async () => ({ reminded: 0, expired: 0 }),
  runEvaluationOfferWave: async () => ({ status: "ok" }),
  sendPendingOkDigest: async () => ({ sent: 0 }),
  sendEvaluatorDailyDigest: async () => ({ sent: 1, failed: [] }),
  runHandoffResumeTick: async () => ({ offered: 0 }),
  runPortalInviteTick: async () => ({ sent: 0 }),
  markInbound: async () => undefined,
  enqueueInbound: async (payload: { messageSid?: string }) => payload.messageSid || null,
  processInboundTwilioMessage: async () => undefined,
  isValidTwilioSignature: () => true,
  buildEmergencyMessage: (name: string, time: string) => `MSG[${name}|${time}]`,
  createEmergencyVoiceCall: async () => ({ success: true, callSid: "CA_NEW" }),
  sendEmergencyFallback: async () => undefined,
  authenticateAgent: async () => ({ admin: fake.client, agent: { id: "agent-1" } }),
  loadAgentJob: async () => null,
  markDraftGuideSentByRobot: async () => undefined,
  saveScreenshot: async () => null,
  revalidatePath: () => undefined,
});

export const state = {
  calls: [] as { name: string; args: unknown[] }[],
  impl: defaultImpl(),
  adminCreated: 0,
  logs: [] as unknown[][],
};

export function callsOf(name: string) {
  return state.calls.filter((c) => c.name === name);
}

export function resetState() {
  state.calls.length = 0;
  state.impl = defaultImpl();
  state.adminCreated = 0;
  state.logs.length = 0;
  fake.reset();
}

function spy(name: string): Impl {
  return (...args: unknown[]) => {
    state.calls.push({ name, args });
    return state.impl[name](...args);
  };
}

function exportsOf(names: string[], extra: Record<string, unknown> = {}) {
  const namedExports: Record<string, unknown> = { ...extra };
  for (const n of names) namedExports[n] = spy(n);
  return { namedExports };
}

/** Registra os mocks dos modulos que as rotas importam. `except` lista modulos que devem ficar reais. */
export function installMocks(except: string[] = []) {
  const real = (name: string) => except.includes(name);
  const mockModule = (name: string, options: Parameters<typeof mock.module>[1]) => {
    if (!real(name)) mock.module(name, options);
  };
  mockModule("@/lib/supabase/admin", {
    namedExports: {
      createAdminClient: () => {
        state.adminCreated += 1;
        return fake.client;
      },
    },
  });
  mockModule("@/lib/registration-drafts-process", exportsOf(["claimAndProcessDrafts"]));
  mockModule("@/lib/insurance-intake-process", exportsOf(["claimAndProcessIntakeBatches", "sweepIntakeLeadsAwaitingDocuments"]));
  mockModule("@/lib/whatsapp", exportsOf(["sendWhatsApp", "getWhatsAppTemplateForCategory"]));
  mockModule("@/lib/evaluation-offer", exportsOf(["tickEvaluationOffers"]));
  mockModule("@/lib/evaluation-offer-wave", exportsOf(["runEvaluationOfferWave"]));
  mockModule("@/lib/evaluation-offer-pending-digest", exportsOf(["sendPendingOkDigest"]));
  mockModule("@/lib/evaluator-daily-digest", exportsOf(["sendEvaluatorDailyDigest"]));
  mockModule("@/lib/handoff-resume", exportsOf(["runHandoffResumeTick"]));
  mockModule("@/lib/portal-invite", exportsOf(["runPortalInviteTick"]));
  mockModule("@/lib/twilio-inbound-queue", exportsOf(["markInbound", "enqueueInbound"], { INBOUND_MAX_ATTEMPTS: 5 }));
  mockModule("@/lib/twilio-inbound", exportsOf(["processInboundTwilioMessage"]));
  mockModule("@/lib/twilio", exportsOf(["isValidTwilioSignature"]));
  mockModule("@/lib/twilio-voice", exportsOf(["buildEmergencyMessage", "createEmergencyVoiceCall", "sendEmergencyFallback"]));
  mockModule("@/lib/portal-robot", exportsOf(["authenticateAgent", "loadAgentJob", "markDraftGuideSentByRobot", "saveScreenshot"]));
  mockModule("next/cache", exportsOf(["revalidatePath"]));
}

let consoleMocks: { mock: { restore(): void } }[] = [];

/** Silencia e captura console.error/log durante o teste (as rotas logam em todo caminho de erro). */
export function captureConsole() {
  const err = mock.method(console, "error", (...a: unknown[]) => void state.logs.push(["error", ...a]));
  const log = mock.method(console, "log", (...a: unknown[]) => void state.logs.push(["log", ...a]));
  consoleMocks = [err, log];
  return { err, log };
}

/** Nao use mock.restoreAll(): ele tambem desfaz os mocks de modulo. */
export function restoreConsole() {
  for (const m of consoleMocks) m.mock.restore();
  consoleMocks = [];
}

export const CRON_SECRET = "segredo-do-cron-de-teste";

export function cronRequest(url: string, init: { secret?: string | null; method?: string; body?: string } = {}): NextRequest {
  const headers: Record<string, string> = {};
  if (init.secret !== null) headers["x-cron-secret"] = init.secret ?? CRON_SECRET;
  return new NextRequest(url, { method: init.method ?? "POST", headers, body: init.body });
}
