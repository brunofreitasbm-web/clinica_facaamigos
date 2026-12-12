// Caracterização de lib/twilio-preanamnesis-bot.ts: trava o que o bot faz HOJE.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, statefulSession, twilioModuleMock } from "./helpers/bots-anamnese-fake-supabase.ts";
import { PRE_ANAMNESIS_QUESTIONS, PREANAM_BUTTON_NO } from "../lib/pre-anamnesis-questions.ts";

const PHONE = "+5511999990000";
const realIdentity = await import("@/lib/clinic-identity");

const fake = createFakeSupabase();
let identityCalls: unknown[][] = [];
let identityResult: { endereco?: string | null } = { endereco: "Rua das Flores, 10" };
let identityThrows = false;

async function load() {
  mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fake.client } });
  mock.module("@/lib/twilio", { namedExports: twilioModuleMock() });
  mock.module("@/lib/clinic-identity", {
    namedExports: {
      CLINIC_NAME: realIdentity.CLINIC_NAME,
      CLINIC_MAPS_URL: realIdentity.CLINIC_MAPS_URL,
      getClinicIdentity: async (...args: unknown[]) => {
        identityCalls.push(args);
        if (identityThrows) throw new Error("falha identidade");
        return identityResult;
      },
    },
  });
  return import("@/lib/twilio-preanamnesis-bot");
}

beforeEach(() => {
  fake.reset();
  identityCalls = [];
  identityResult = { endereco: "Rua das Flores, 10" };
  identityThrows = false;
});
afterEach(() => mock.reset());

const session = (step: string, extra: Record<string, unknown> = {}) => ({
  phone_number: PHONE,
  current_step: step,
  collected_data: { prefill_request_id: "req-1", child_name: "Ana", ...extra },
});

test("sem sessão ou etapa que não é pre_anamnesis: não trata", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, null);
  assert.deepEqual(await processPreAnamnesisStep({ from: "whatsapp:+5511999990000", body: "oi" }), { handled: false, replyMessage: "" });
  fake.reset();
  statefulSession(fake, session("awaiting_plan"));
  assert.equal((await processPreAnamnesisStep({ from: PHONE, body: "oi" })).handled, false);
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("sessão pre_anamnesis sem prefill_request_id: não trata e não grava", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, { phone_number: PHONE, current_step: "pre_anamnesis_q0", collected_data: {} });
  assert.equal((await processPreAnamnesisStep({ from: PHONE, body: "oi" })).handled, false);
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("lê a sessão pelo telefone normalizado em E.164", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_consent"));
  await processPreAnamnesisStep({ from: "whatsapp:11999990000", body: "sim" });
  const sel = fake.of("chatbot_sessions", "select")[0];
  assert.equal(fake.filterVal(sel, "phone_number"), PHONE);
});

test("consentimento: qualquer resposta que não recusa vira consentimento e abre a pergunta 0", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_consent", { answers: { velha: "x" } }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "blablabla" });
  assert.equal(r.handled, true);
  assert.equal(r.replyMessage, `Ótimo, obrigado! 🙏\n\n${PRE_ANAMNESIS_QUESTIONS[0].prompt}`);
  const upd = fake.of("chatbot_sessions", "update")[0];
  assert.equal(upd.payload.current_step, "pre_anamnesis_q0");
  // PINADO: respostas antigas em collected_data são zeradas ao consentir; prefill_request_id e child_name ficam.
  assert.deepEqual(upd.payload.collected_data, { prefill_request_id: "req-1", child_name: "Ana", answers: {} });
  assert.equal(fake.filterVal(upd, "phone_number"), PHONE);
  assert.equal(fake.of("anamnesis_prefill_requests").filter((c) => c.op !== "select").length, 0);
});

test("consentimento com mensagem vazia também consente", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_consent"));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "" });
  assert.match(r.replyMessage, /^Ótimo, obrigado!/);
  assert.equal(fake.of("chatbot_sessions", "update")[0].payload.current_step, "pre_anamnesis_q0");
});

for (const [label, body, button] of [
  ["botão Não", "qualquer", PREANAM_BUTTON_NO],
  ["PULAR", "Pular", null],
  ["NÃO", "Não", null],
  ["N", "n", null],
  ["frase com 'não quero'", "Não quero responder isso agora", null],
] as const) {
  test(`recusa no consentimento (${label}): marca recusado e zera a sessão`, async () => {
    const { processPreAnamnesisStep } = await load();
    statefulSession(fake, session("pre_anamnesis_consent"));
    const r = await processPreAnamnesisStep({ from: PHONE, body, buttonPayload: button });
    assert.equal(r.handled, true);
    assert.equal(r.replyMessage, "Sem problemas! Vamos preencher tudo com você presencialmente no dia da consulta. Até breve! 👋");
    const req = fake.of("anamnesis_prefill_requests", "update")[0];
    assert.equal(req.payload.status, "recusado");
    assert.ok(req.payload.declined_at);
    assert.equal(fake.filterVal(req, "id"), "req-1");
    const sess = fake.of("chatbot_sessions", "update")[0];
    assert.equal(sess.payload.current_step, "idle");
    assert.deepEqual(sess.payload.collected_data, {});
  });
}

test("PINADO: 'nao' como parte de frase que não é 'não quero' NÃO recusa (ex.: 'não sei' consente)", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_consent"));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "não sei" });
  assert.match(r.replyMessage, /^Ótimo, obrigado!/);
});

test("PINADO: 'nao quero' em qualquer lugar do texto recusa (inclusive 'não quero perder essa consulta')", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q1", { answers: {} }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "Não quero perder essa consulta, pode seguir" });
  assert.equal(r.replyMessage, "Sem problemas! Vamos preencher o restante com você presencialmente. Até breve! 👋");
  assert.equal(fake.of("anamnesis_prefill_requests", "update")[0].payload.status, "recusado");
});

test("pergunta intermediária: grava a resposta (texto cru, sem trim interno) e avança para a próxima", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q0", { answers: {} }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "  Atraso na fala  " });
  assert.equal(r.replyMessage, PRE_ANAMNESIS_QUESTIONS[1].prompt);
  const upd = fake.of("chatbot_sessions", "update")[0];
  assert.equal(upd.payload.current_step, "pre_anamnesis_q1");
  assert.deepEqual(upd.payload.collected_data.answers, { queixa_principal: "Atraso na fala" });
  assert.equal(upd.payload.collected_data.prefill_request_id, "req-1");
});

test("respostas acumulam entre perguntas e a chave vem da lista de perguntas", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q2", { answers: { queixa_principal: "A", historico_gestacao_desenvolvimento: "B" } }));
  await processPreAnamnesisStep({ from: PHONE, body: "Nenhum" });
  const upd = fake.of("chatbot_sessions", "update")[0];
  assert.equal(upd.payload.current_step, "pre_anamnesis_q3");
  assert.deepEqual(upd.payload.collected_data.answers, {
    queixa_principal: "A",
    historico_gestacao_desenvolvimento: "B",
    diagnosticos_medicamentos: "Nenhum",
  });
});

test("resposta vazia: pede de novo sem gravar e sem avançar", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q3", { answers: {} }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "   " });
  assert.equal(r.handled, true);
  assert.equal(r.replyMessage, `Não recebi sua resposta. ${PRE_ANAMNESIS_QUESTIONS[3].prompt}`);
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("índice de pergunta fora da lista: não trata", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q99", { answers: {} }));
  assert.deepEqual(await processPreAnamnesisStep({ from: PHONE, body: "oi" }), { handled: false, replyMessage: "" });
  assert.equal(fake.calls.filter((c) => c.op !== "select").length, 0);
});

test("etapa pre_anamnesis_xyz desconhecida (passa o startsWith): não trata", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_outra"));
  assert.deepEqual(await processPreAnamnesisStep({ from: PHONE, body: "oi" }), { handled: false, replyMessage: "" });
});

test("recusa no meio das perguntas: marca recusado, zera a sessão e não grava resposta parcial", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q2", { answers: { queixa_principal: "A" } }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "pular" });
  assert.equal(r.replyMessage, "Sem problemas! Vamos preencher o restante com você presencialmente. Até breve! 👋");
  const req = fake.of("anamnesis_prefill_requests", "update");
  assert.equal(req.length, 1);
  assert.equal(req[0].payload.status, "recusado");
  assert.equal(req[0].payload.structured, undefined);
  assert.equal(fake.of("chatbot_sessions", "update")[0].payload.current_step, "idle");
});

test("recusa por botão no meio das perguntas vale mesmo com texto vazio", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session("pre_anamnesis_q0", { answers: {} }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "", buttonPayload: PREANAM_BUTTON_NO });
  assert.match(r.replyMessage, /^Sem problemas!/);
});

const lastIdx = PRE_ANAMNESIS_QUESTIONS.length - 1;
const allButLast = Object.fromEntries(PRE_ANAMNESIS_QUESTIONS.slice(0, lastIdx).map((q) => [q.key, `r-${q.key}`]));

test("última pergunta: grava structured, marca respondido, zera a sessão e agradece com endereço", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, session(`pre_anamnesis_q${lastIdx}`, { answers: allButLast }));
  fake.when("anamnesis_prefill_requests", "select", { data: { patients: { clinic_id: "clinic-9" } }, error: null });
  const r = await processPreAnamnesisStep({ from: PHONE, body: "Que ele melhore" });
  assert.equal(r.handled, true);
  const upd = fake.of("anamnesis_prefill_requests", "update")[0];
  assert.equal(upd.payload.status, "respondido");
  assert.ok(upd.payload.responded_at);
  assert.deepEqual(upd.payload.structured, { ...allButLast, [PRE_ANAMNESIS_QUESTIONS[lastIdx].key]: "Que ele melhore" });
  assert.equal(fake.filterVal(upd, "id"), "req-1");
  const sess = fake.of("chatbot_sessions", "update")[0];
  assert.equal(sess.payload.current_step, "idle");
  assert.deepEqual(sess.payload.collected_data, {});
  assert.match(r.replyMessage, /^Muito obrigado! 🙏 Recebemos as informações sobre \*Ana\*\./);
  assert.match(r.replyMessage, /Rua das Flores, 10/);
  assert.match(r.replyMessage, /Como chegar: https:\/\//);
  assert.equal(identityCalls[0][1], "clinic-9");
});

test("última pergunta sem endereço cadastrado: mensagem sai sem o bloco de localização", async () => {
  const { processPreAnamnesisStep } = await load();
  identityResult = { endereco: null };
  statefulSession(fake, session(`pre_anamnesis_q${lastIdx}`, { answers: allButLast }));
  const r = await processPreAnamnesisStep({ from: PHONE, body: "ok" });
  assert.doesNotMatch(r.replyMessage, /📍|Como chegar/);
  assert.match(r.replyMessage, /Aguardamos vocês/);
});

test("PINADO: erro ao montar o endereço é engolido; o lead recebe agradecimento sem endereço e o dado já foi gravado", async () => {
  const { processPreAnamnesisStep } = await load();
  identityThrows = true;
  const errors: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => void errors.push(a);
  try {
    statefulSession(fake, session(`pre_anamnesis_q${lastIdx}`, { answers: allButLast }));
    const r = await processPreAnamnesisStep({ from: PHONE, body: "ok" });
    assert.equal(r.handled, true);
    assert.doesNotMatch(r.replyMessage, /📍/);
    assert.equal(fake.of("anamnesis_prefill_requests", "update")[0].payload.status, "respondido");
    assert.equal(errors.length, 1);
  } finally {
    console.error = orig;
  }
});

test("sem nome da criança, o agradecimento usa 'seu(sua) filho(a)'", async () => {
  const { processPreAnamnesisStep } = await load();
  statefulSession(fake, {
    phone_number: PHONE,
    current_step: `pre_anamnesis_q${lastIdx}`,
    collected_data: { prefill_request_id: "req-1", answers: allButLast },
  });
  const r = await processPreAnamnesisStep({ from: PHONE, body: "ok" });
  assert.match(r.replyMessage, /sobre \*seu\(sua\) filho\(a\)\*/);
});

test("fluxo completo: consentimento, todas as perguntas e fechamento", async () => {
  const { processPreAnamnesisStep } = await load();
  const state = statefulSession(fake, session("pre_anamnesis_consent"));
  await processPreAnamnesisStep({ from: PHONE, body: "sim" });
  for (let i = 0; i < PRE_ANAMNESIS_QUESTIONS.length; i++) {
    assert.equal(state.row?.current_step, `pre_anamnesis_q${i}`);
    await processPreAnamnesisStep({ from: PHONE, body: `resp ${i}` });
  }
  assert.equal(state.row?.current_step, "idle");
  const final = fake.of("anamnesis_prefill_requests", "update").at(-1)!;
  assert.equal(final.payload.status, "respondido");
  assert.equal(Object.keys(final.payload.structured).length, PRE_ANAMNESIS_QUESTIONS.length);
  assert.equal(final.payload.structured.queixa_principal, "resp 0");
});
