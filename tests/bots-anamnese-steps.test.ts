// A lista de etapas do bot de anamnese existe copiada em 4 lugares. Este teste trava que as cópias
// concordam (o bug "16 leads travados" veio de uma etapa esquecida numa delas):
//   1. OWN_STEPS em lib/twilio-anamnesis-bot.ts (observável: a etapa é tratada pelo bot?)
//   2. ANAMNESIS_AWAITING_ATTACHMENT_STEPS em lib/twilio-router-readers.ts
//   3. canonicalAnamnesisStep em lib/anamnesis-bot-pure.ts
//   4. AGENDAR_STEPS / resumeQuestionFor em lib/handoff-resume-pure.ts
// Ao acrescentar uma etapa, este arquivo falha até as quatro listas serem atualizadas juntas.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, statefulSession, twilioModuleMock } from "./helpers/bots-anamnese-fake-supabase.ts";
import { canonicalAnamnesisStep } from "../lib/anamnesis-bot-pure.ts";
import { buildResumeSnapshot, isResumableSession, resumeQuestionFor } from "../lib/handoff-resume-pure.ts";

const PHONE = "+5511999990000";

/** Etapas gravadas hoje em chatbot_sessions.current_step pelo bot, já canônicas. */
const CANONICAL_STEPS = [
  "awaiting_guardian_name",
  "legacy_identity",
  "awaiting_child_name",
  "awaiting_child_birth_date",
  "awaiting_plan",
  "awaiting_therapies",
  "awaiting_documents",
  "awaiting_laudo",
  "awaiting_carteirinha",
  "awaiting_carteirinha_verso",
  "awaiting_documento_identidade",
  "awaiting_card_number",
  "awaiting_another_child",
  "pending_supervisor",
  "awaiting_slot_selection",
] as const;

/** Etapas do fluxo antigo (14 mensagens) que ainda podem existir em sessões paradas. */
const LEGACY_STEPS: Record<string, string> = {
  awaiting_guardian_cpf: "legacy_identity",
  awaiting_guardian_email: "legacy_identity",
  awaiting_payment_mode: "awaiting_plan",
  awaiting_has_laudo: "awaiting_laudo",
  awaiting_laudo_pdf: "awaiting_laudo",
  awaiting_has_guia: "awaiting_carteirinha",
  awaiting_guia_pdf: "awaiting_carteirinha",
  awaiting_carteirinha_frente: "awaiting_carteirinha",
};

/** Etapas do AGENDAR em que a família ainda responde (as que a retomada pós-atendente restaura). */
const RESUMABLE = [
  "awaiting_guardian_name",
  "awaiting_child_name",
  "awaiting_child_birth_date",
  "awaiting_plan",
  "awaiting_therapies",
  "awaiting_documents",
  "awaiting_laudo",
  "awaiting_carteirinha",
  "awaiting_carteirinha_verso",
  "awaiting_documento_identidade",
  "awaiting_card_number",
] as const;

/** Etapas em que o bot espera (ou aceita) um anexo. */
const MEDIA_STEPS = ["awaiting_documents", "awaiting_laudo", "awaiting_carteirinha", "awaiting_carteirinha_verso", "awaiting_documento_identidade", "awaiting_card_number"] as const;

const fake = createFakeSupabase();
let loaded: Promise<typeof import("@/lib/twilio-anamnesis-bot")> | null = null;

function load() {
  loaded ??= (async () => {
    mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fake.client } });
    mock.module("@/lib/twilio", { namedExports: twilioModuleMock() });
    mock.module("@/lib/after-response", { namedExports: { runAfterResponse: () => true } });
    mock.module("@/lib/whatsapp-lead", {
      namedExports: { upsertWhatsappLead: async () => null, registerLeadMedia: async () => ({}), enrichLeadFromDocuments: async () => {} },
    });
    mock.module("@/lib/registration-drafts-bot", { namedExports: { syncBotDraft: async () => {}, registerBotDraftFiles: async () => {} } });
    mock.module("@/lib/welcome-menu", { namedExports: { sendMainMenu: async () => ({ replyMessage: "MENU" }) } });
    return import("@/lib/twilio-anamnesis-bot");
  })();
  return loaded;
}

beforeEach(() => {
  fake.reset();
  fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }], error: null });
  fake.when("specialties", "select", { data: [{ value: "fonoaudiologia", label: "Fonoaudiologia" }], error: null });
});
afterEach(() => {
  loaded = null;
  mock.reset();
});

async function botHandlesStep(step: string): Promise<boolean> {
  const { processAnamnesisChatbotStep } = await load();
  fake.calls.length = 0;
  statefulSession(fake, { phone_number: PHONE, current_step: step, collected_data: {}, flow: null, lead_id: null });
  // "atendente" é o sonar: toda etapa DESTA máquina escala; etapas de outros bots não são tratadas.
  const r = await processAnamnesisChatbotStep({ from: PHONE, body: "atendente" });
  return r.handled && r.escalate === true;
}

test("canonicalAnamnesisStep: etapas antigas mapeiam para a etapa equivalente; as atuais passam intactas", () => {
  for (const [legacy, canonical] of Object.entries(LEGACY_STEPS)) {
    assert.equal(canonicalAnamnesisStep(legacy), canonical, legacy);
  }
  for (const step of CANONICAL_STEPS) assert.equal(canonicalAnamnesisStep(step), step, step);
  assert.equal(canonicalAnamnesisStep("idle"), "idle");
  assert.equal(canonicalAnamnesisStep("qualquer_coisa"), "qualquer_coisa");
});

test("toda etapa canônica mapeada pelas etapas antigas pertence à lista canônica", () => {
  for (const canonical of Object.values(LEGACY_STEPS)) assert.ok((CANONICAL_STEPS as readonly string[]).includes(canonical), canonical);
});

test("OWN_STEPS do bot: trata exatamente as etapas canônicas e as antigas que as originam", async () => {
  for (const step of [...CANONICAL_STEPS, ...Object.keys(LEGACY_STEPS)]) {
    assert.equal(await botHandlesStep(step), true, `deveria tratar ${step}`);
  }
});

test("OWN_STEPS do bot: não trata etapas de outros bots nem nomes parecidos", async () => {
  for (const step of [
    "pre_anamnesis_consent",
    "pre_anamnesis_q0",
    "intake_awaiting_documents",
    "intake_awaiting_slot",
    "eval_offer_awaiting_interest",
    "awaiting_guardian_phone",
    "awaiting_documentos",
    "awaiting_rg",
  ]) {
    assert.equal(await botHandlesStep(step), false, `não deveria tratar ${step}`);
  }
});

test("PINADO: 'completed' e 'idle' não estão na lista, mas o bot os trata à parte (escala com ATENDENTE)", async () => {
  assert.equal(await botHandlesStep("idle"), true);
  assert.equal(await botHandlesStep("completed"), true);
});

test("ANAMNESIS_AWAITING_ATTACHMENT_STEPS (lib/twilio-router-readers.ts) cobre toda etapa em que o bot espera anexo e as antigas equivalentes", async () => {
  const { ANAMNESIS_AWAITING_ATTACHMENT_STEPS: awaiting } = await import("@/lib/twilio-router-readers");
  for (const step of MEDIA_STEPS) assert.ok(awaiting.has(step), `falta ${step} (causou 16 leads travados)`);
  for (const [legacy, canonical] of Object.entries(LEGACY_STEPS)) {
    if ((MEDIA_STEPS as readonly string[]).includes(canonical)) assert.ok(awaiting.has(legacy), `falta a etapa antiga ${legacy}`);
  }
});

test("ANAMNESIS_AWAITING_ATTACHMENT_STEPS: conjunto exato de hoje, só com etapas que o bot conhece", async () => {
  const { ANAMNESIS_AWAITING_ATTACHMENT_STEPS: awaiting } = await import("@/lib/twilio-router-readers");
  assert.deepEqual([...awaiting].sort(), [
    "awaiting_card_number",
    "awaiting_carteirinha",
    "awaiting_carteirinha_frente",
    "awaiting_carteirinha_verso",
    "awaiting_documento_identidade",
    "awaiting_documents",
    "awaiting_guia_pdf",
    "awaiting_has_guia",
    "awaiting_has_laudo",
    "awaiting_laudo",
    "awaiting_laudo_pdf",
  ]);
  const known = new Set([...CANONICAL_STEPS, ...Object.keys(LEGACY_STEPS)]);
  for (const step of awaiting) assert.ok(known.has(step), `${step} não é etapa do bot`);
});

test("AGENDAR_STEPS (retomada): conjunto exato de hoje, todas tratadas pelo bot e todas com pergunta de retomada", async () => {
  const all = [...CANONICAL_STEPS, ...Object.keys(LEGACY_STEPS), "idle", "completed", "foo"];
  const resumable = all.filter((s) => isResumableSession({ current_step: s, flow: null }));
  assert.deepEqual([...resumable].sort(), [...RESUMABLE].sort());
  for (const step of resumable) {
    assert.equal(await botHandlesStep(step), true, step);
    assert.notEqual(resumeQuestionFor(step, {}), "", `sem pergunta de retomada para ${step}`);
  }
});

test("só retoma o AGENDAR (sem flow) ou a oferta de horários (flow eval_offer com etapa da oferta)", () => {
  assert.equal(isResumableSession({ current_step: "awaiting_plan", flow: "intake" }), false);
  assert.equal(isResumableSession({ current_step: "awaiting_plan", flow: "eval_offer" }), false);
  assert.equal(isResumableSession({ current_step: "eval_offer_awaiting_choice", flow: null }), false);
  assert.equal(isResumableSession({ current_step: "eval_offer_awaiting_choice", flow: "eval_offer" }), true);
  assert.equal(isResumableSession(null), false);
});

test("resumeQuestionFor só tem texto para as etapas retomáveis", () => {
  for (const step of [...CANONICAL_STEPS, ...Object.keys(LEGACY_STEPS), "idle", "completed"]) {
    const has = resumeQuestionFor(step, {}) !== "";
    assert.equal(has, (RESUMABLE as readonly string[]).includes(step), step);
  }
});

test("PINADO: etapas antigas e etapas pós-envio não são retomáveis (a captura lê a etapa crua da sessão)", () => {
  for (const step of [...Object.keys(LEGACY_STEPS), "legacy_identity", "pending_supervisor", "awaiting_slot_selection"]) {
    assert.equal(isResumableSession({ current_step: step, flow: null }), false, step);
    assert.equal(buildResumeSnapshot({ current_step: step, flow: null }, "2026-11-09T14:00:00Z"), null, step);
  }
});

test("retomada ida e volta: restaurar a etapa guardada faz o bot aceitar a resposta típica daquela etapa", async () => {
  const { processAnamnesisChatbotStep } = await load();
  const answers: Record<string, string> = {
    awaiting_guardian_name: "Maria Silva",
    awaiting_child_name: "Ana Souza",
    awaiting_child_birth_date: "15/03/2018",
    awaiting_plan: "Unimed",
    awaiting_therapies: "1",
  };
  const expectedNext: Record<string, string> = {
    awaiting_guardian_name: "awaiting_child_name",
    awaiting_child_name: "awaiting_child_birth_date",
    awaiting_child_birth_date: "awaiting_plan",
    awaiting_plan: "awaiting_therapies",
    awaiting_therapies: "awaiting_documents",
  };
  for (const [step, answer] of Object.entries(answers)) {
    fake.reset();
    fake.when("insurers", "select", { data: [{ id: "i1", name: "Unimed" }], error: null });
    fake.when("specialties", "select", { data: [{ value: "fonoaudiologia", label: "Fonoaudiologia" }], error: null });
    const snap = buildResumeSnapshot({ current_step: step, flow: null, lead_id: null, collected_data: step === "awaiting_plan" ? { guardian_name: "Maria Silva", child_name: "Ana Souza", child_birth_date: "2018-03-15" } : { child_name: "Ana Souza", is_private: false } }, "2026-11-09T14:00:00Z");
    assert.ok(snap, step);
    const st = statefulSession(fake, { phone_number: PHONE, current_step: snap.step, flow: snap.flow, lead_id: snap.lead_id, collected_data: snap.collected_data });
    const r = await processAnamnesisChatbotStep({ from: PHONE, body: answer });
    assert.equal(r.handled, true, step);
    assert.equal(st.row?.current_step, expectedNext[step], step);
  }
});
