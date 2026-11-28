// Mocks dos módulos de integração usados por app/supervisao/acolhimento-actions.ts
// (processamento de lotes, bot do WhatsApp, cálculo de horários, laudo).
import { mock } from "node:test";
import type { Harness } from "./acolhimento-drafts-fake-supabase.ts";

type Slot = Record<string, unknown>;
type Result = { success: boolean; error?: string };

export function installSupervisaoMocks(ctx: Harness) {
  const fx = {
    claim: (async () => []) as (p: unknown) => Promise<Array<{ status: string; error?: string }>>,
    ingest: (async () => ({ status: "done" })) as (...a: unknown[]) => Promise<{ status: string; error?: string }>,
    evalSlots: (async () => []) as (...a: unknown[]) => Promise<Slot[]>,
    abaSlots: (async () => []) as (...a: unknown[]) => Promise<Slot[]>,
    start: (async () => ({ success: true })) as (id: string) => Promise<Result>,
    push: (async () => ({ success: true })) as (id: string, text: string) => Promise<Result>,
    laudo: (async () => undefined) as (id: string) => Promise<unknown>,
    afterError: null as null | Error,
  };
  const rec = {
    claims: [] as unknown[],
    ingests: [] as unknown[][],
    evalSlotCalls: [] as unknown[][],
    abaSlotCalls: [] as unknown[][],
    pushes: [] as Array<{ leadId: string; text: string }>,
    awaiting: [] as Array<{ leadId: string; phone: string; slots: unknown }>,
    laudos: [] as string[],
  };

  mock.module("@/lib/insurance-intake-process", {
    namedExports: {
      claimAndProcessIntakeBatches: async (p: unknown) => {
        rec.claims.push(p);
        ctx.log.push({ kind: "claim", p });
        return fx.claim(p);
      },
      ingestPreExtractedIntakeBatch: async (...a: unknown[]) => {
        rec.ingests.push(a);
        ctx.log.push({ kind: "ingest" });
        return fx.ingest(...a);
      },
    },
  });
  mock.module("@/lib/evaluation-offer-slots", {
    namedExports: {
      computeEvaluationOfferSlots: async (...a: unknown[]) => {
        rec.evalSlotCalls.push(a);
        return fx.evalSlots(...a);
      },
    },
  });
  mock.module("@/lib/aba-training-slots", {
    namedExports: {
      computeAbaTrainingSlots: async (...a: unknown[]) => {
        rec.abaSlotCalls.push(a);
        return fx.abaSlots(...a);
      },
    },
  });
  mock.module("@/lib/twilio-intake-bot", {
    namedExports: {
      startIntakeConversation: async (id: string) => {
        ctx.log.push({ kind: "start", id });
        return fx.start(id);
      },
      pushIntakeUpdate: async (leadId: string, text: string) => {
        ctx.log.push({ kind: "push", leadId });
        rec.pushes.push({ leadId, text });
        return fx.push(leadId, text);
      },
      setIntakeAwaitingSlot: async (leadId: string, phone: string, slots: unknown) => {
        ctx.log.push({ kind: "awaiting", leadId });
        rec.awaiting.push({ leadId, phone, slots });
      },
    },
  });
  mock.module("@/lib/laudo-extraction", {
    namedExports: {
      runLaudoExtraction: async (id: string) => {
        rec.laudos.push(id);
        return fx.laudo(id);
      },
    },
  });

  function reset() {
    fx.claim = async () => [];
    fx.ingest = async () => ({ status: "done" });
    fx.evalSlots = async () => [];
    fx.abaSlots = async () => [];
    fx.start = async () => ({ success: true });
    fx.push = async () => ({ success: true });
    fx.laudo = async () => undefined;
    for (const k of Object.keys(rec) as Array<keyof typeof rec>) (rec[k] as unknown[]).length = 0;
  }
  return { fx, rec, reset };
}

export function kinds(ctx: Harness) {
  return ctx.log.map((e) => (e.kind === "db" ? `${(e as { client: string }).client}:${(e as { table: string }).table}:${(e as { op: string }).op}` : e.kind));
}
