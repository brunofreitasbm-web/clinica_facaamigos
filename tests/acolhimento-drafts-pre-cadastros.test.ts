// Caracterização de app/recepcao/pre-cadastros/actions.ts (conferência, rejeição,
// reprocesso e link de arquivo do rascunho). Trava o comportamento de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { installCommonMocks, filterOf, type Call } from "./helpers/acolhimento-drafts-fake-supabase.ts";

const ctx = installCommonMocks();

const fx = {
  merged: null as null | ((id: string) => string),
  offer: (async () => ({ status: "sent", offerId: "o1" })) as (p: unknown) => Promise<unknown>,
  windowOpen: true,
  claim: (async () => []) as (p: unknown) => Promise<unknown[]>,
  whatsappFail: false,
};
const sent: Array<{ to: string; message: string }> = [];
const offers: unknown[] = [];
const merges: string[] = [];
const claims: unknown[] = [];

mock.module("@/lib/whatsapp", {
  namedExports: {
    sendWhatsApp: async (p: { to: string; message: string }) => {
      ctx.log.push({ kind: "whatsapp", to: p.to, message: p.message });
      sent.push(p);
      if (fx.whatsappFail) throw new Error("twilio fora do ar");
      return { success: true };
    },
  },
});
mock.module("@/lib/patient-merge", {
  namedExports: {
    mergeDuplicatesOf: async (id: string) => {
      ctx.log.push({ kind: "merge", id });
      merges.push(id);
      return fx.merged ? fx.merged(id) : id;
    },
  },
});
mock.module("@/lib/evaluation-offer", {
  namedExports: {
    startEvaluationOffer: async (p: unknown) => {
      ctx.log.push({ kind: "offer", p });
      offers.push(p);
      return fx.offer(p);
    },
  },
});
mock.module("@/lib/whatsapp-window", { namedExports: { isWhatsAppWindowOpen: async () => fx.windowOpen } });
mock.module("@/lib/registration-drafts-process", {
  namedExports: {
    claimAndProcessDrafts: async (p: unknown) => {
      claims.push(p);
      return fx.claim(p);
    },
  },
});

const actions = await import("../app/recepcao/pre-cadastros/actions.ts");
const { SIGNED_URL_TTL_SECONDS } = await import("@/lib/file-access");
const { DEV_CLINIC_ID } = await import("@/lib/constants");

const NOW = "2026-11-28T12:00:00.000Z";

beforeEach(() => {
  ctx.reset();
  fx.merged = null;
  fx.offer = async () => ({ status: "sent", offerId: "o1" });
  fx.windowOpen = true;
  fx.claim = async () => [];
  fx.whatsappFail = false;
  sent.length = 0;
  offers.length = 0;
  merges.length = 0;
  claims.length = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  ctx.asRole("recepcao");
});
after(() => {
  mock.timers.reset();
  mock.reset();
});

function fd(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

function draftRow(extra: Record<string, unknown> = {}) {
  return {
    id: "d1",
    patient_id: null,
    guardian_id: null,
    source_phone: "+5591988887777",
    clinic_id: "clinic-1",
    authorization_id: null,
    authorized_guide: null,
    ...extra,
  };
}

function programDraft(extra: Record<string, unknown> = {}) {
  ctx.user.on("registration_drafts", "select", { data: draftRow(extra) });
}

function index(pred: (e: { kind: string }) => boolean) {
  return ctx.log.findIndex(pred);
}

function finalDraftUpdate() {
  return ctx.calls({ client: "admin", table: "registration_drafts", op: "update" }).at(-1)!;
}

// --------------------------------------------------------------------------
// validateRegistrationDraft: portão, rascunho e criação de paciente
// --------------------------------------------------------------------------

test("validate: papel responsavel e negado e nada e gravado", async () => {
  ctx.reset();
  ctx.asRole("responsavel");
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r, { success: false, error: "Você não tem permissão para esta ação." });
  assert.equal(ctx.calls({ table: "registration_drafts" }).length, 0);
});

test("validate: sem sessao devolve pedido de novo login", async () => {
  ctx.user.user = null;
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r, { success: false, error: "Sessão expirada. Faça login de novo." });
});

test("validate: rascunho inexistente", async () => {
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r, { success: false, error: "Rascunho não encontrado." });
  const q = ctx.calls({ table: "registration_drafts", op: "select" })[0];
  assert.deepEqual(filterOf(q, "eq", "id"), ["eq", "id", "d1"]);
});

test("validate: sem nenhum bloco e sem paciente vinculado pede para selecionar paciente", async () => {
  programDraft();
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r, { success: false, error: "Selecione ou preencha os dados do paciente antes de confirmar." });
  assert.equal(ctx.calls({ table: "registration_drafts", op: "update" }).length, 0);
});

test("validate: criar paciente exige nome e data de nascimento", async () => {
  programDraft();
  const r = await actions.validateRegistrationDraft("d1", fd({ apply_patient: "on", patient_full_name: "Davi" }));
  assert.deepEqual(r, { success: false, error: "Preencha nome e data de nascimento da criança para criar o cadastro." });
  assert.equal(ctx.calls({ table: "patients", op: "insert" }).length, 0);
});

test("validate: cria paciente interessado, grava o vinculo no rascunho na hora e normaliza campos", async () => {
  programDraft();
  ctx.user.on("patients", "insert", { data: { id: "p-new" } });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({
      apply_patient: "on",
      patient_full_name: " Davi Átila ",
      patient_birth_date: "2020-05-01",
      patient_cpf: "123.456.789-09",
      patient_sexo: "X",
      patient_naturalidade: "Belém",
      patient_cid: "F84",
      patient_complaint: "",
    }),
  );
  assert.equal(r.success, true);
  const insert = ctx.calls({ client: "user", table: "patients", op: "insert" })[0];
  assert.deepEqual(insert.payload, {
    clinic_id: DEV_CLINIC_ID,
    full_name: "Davi Átila",
    birth_date: "2020-05-01",
    cpf: "12345678909",
    sexo: null,
    naturalidade: "Belém",
    cid: "F84",
    complaint: null,
    status: "interessado",
    entry_source: "cadastro_assistido_ia",
    created_by: "user-1",
  });
  // idempotência: o vínculo é gravado logo após criar, ANTES do resto
  const linkIdx = index((e) => e.kind === "db" && (e as Call).client === "admin" && (e as Call).table === "registration_drafts" && (e as Call).op === "update");
  const patientIdx = index((e) => e.kind === "db" && (e as Call).table === "patients" && (e as Call).op === "insert");
  assert.ok(patientIdx < linkIdx);
  const link = ctx.calls({ client: "admin", table: "registration_drafts", op: "update" })[0];
  assert.deepEqual(link.payload, { patient_id: "p-new" });
  assert.deepEqual(filterOf(link, "eq", "id"), ["eq", "id", "d1"]);
});

test("validate: sexo F ou M e mantido", async () => {
  programDraft();
  ctx.user.on("patients", "insert", { data: { id: "p-new" } });
  await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_patient: "on", patient_full_name: "Ana", patient_birth_date: "2020-01-01", patient_sexo: "F" }),
  );
  const insert = ctx.calls({ client: "user", table: "patients", op: "insert" })[0];
  assert.equal((insert.payload as { sexo: string }).sexo, "F");
});

test("validate: falha ao criar paciente devolve erro de CPF e nao toca no rascunho", async () => {
  programDraft();
  ctx.user.on("patients", "insert", { error: { message: "duplicate key", code: "23505" } });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_patient: "on", patient_full_name: "Davi", patient_birth_date: "2020-05-01" }),
  );
  assert.deepEqual(r, { success: false, error: "Não foi possível criar o paciente. Confira o CPF (pode já existir na clínica)." });
  assert.equal(ctx.calls({ client: "admin", table: "registration_drafts" }).length, 0);
});

test("validate: paciente ja vinculado so atualiza campos preenchidos (nao cria outro)", async () => {
  programDraft({ patient_id: "p-old" });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_patient: "on", patient_full_name: "Davi Novo", patient_cid: "F84" }),
  );
  assert.equal(r.success, true);
  assert.equal(ctx.calls({ table: "patients", op: "insert" }).length, 0);
  const upd = ctx.calls({ client: "user", table: "patients", op: "update" })[0];
  assert.deepEqual(upd.payload, { full_name: "Davi Novo", cid: "F84" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "p-old"]);
});

test("validate: link_patient_id do formulario tem prioridade sobre o paciente do rascunho", async () => {
  programDraft({ patient_id: "p-draft" });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_patient: "on", link_patient_id: "p-form", patient_full_name: "X" }),
  );
  assert.equal(r.success && r.patientId, "p-form");
  assert.deepEqual(filterOf(ctx.calls({ table: "patients", op: "update" })[0], "eq", "id"), ["eq", "id", "p-form"]);
});

test("validate: paciente existente sem nenhum campo preenchido nao gera update", async () => {
  programDraft({ patient_id: "p-old" });
  await actions.validateRegistrationDraft("d1", fd({ apply_patient: "on" }));
  assert.equal(ctx.calls({ table: "patients", op: "update" }).length, 0);
});

test("validate: erro ao atualizar paciente existente vira aviso, nao falha", async () => {
  programDraft({ patient_id: "p-old" });
  ctx.user.on("patients", "update", { error: { message: "rls" } });
  const r = await actions.validateRegistrationDraft("d1", fd({ apply_patient: "on", patient_full_name: "Davi" }));
  assert.deepEqual(r.success && r.warnings, ["Paciente já existia, mas alguns campos não puderam ser atualizados."]);
});

test("validate: bloco de endereco normaliza CEP e UF; erro vira aviso", async () => {
  programDraft({ patient_id: "p-old" });
  await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_address: "on", address_cep: "66.000-000", address_logradouro: "Rua A", address_uf: "pa", address_numero: "", address_cidade: "Belém" }),
  );
  const upd = ctx.calls({ table: "patients", op: "update" })[0];
  assert.deepEqual(upd.payload, {
    address_cep: "66000000",
    address_logradouro: "Rua A",
    address_numero: null,
    address_complemento: null,
    address_bairro: null,
    address_cidade: "Belém",
    address_uf: "PA",
  });

  ctx.reset();
  ctx.asRole("recepcao");
  programDraft({ patient_id: "p-old" });
  ctx.user.on("patients", "update", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({ apply_address: "on" }));
  assert.deepEqual(r.success && r.warnings, ["Não foi possível salvar o endereço."]);
});

// --------------------------------------------------------------------------
// responsável
// --------------------------------------------------------------------------

test("validate: criar responsavel sem nome ou telefone falha", async () => {
  programDraft({ patient_id: "p1", source_phone: null });
  const r = await actions.validateRegistrationDraft("d1", fd({ apply_guardian: "on", guardian_full_name: "Maria" }));
  assert.deepEqual(r, { success: false, error: "Preencha nome e telefone do responsável para criar o cadastro." });
});

test("validate: responsavel novo usa o telefone do rascunho quando o form nao traz e vira financeiro/emergencia", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("guardians", "insert", { data: { id: "g-new" } });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_guardian: "on", guardian_full_name: "Maria", guardian_cpf: "111.222.333-96", guardian_relationship: "mãe" }),
  );
  assert.equal(r.success, true);
  const ins = ctx.calls({ table: "guardians", op: "insert" })[0];
  assert.deepEqual(ins.payload, {
    patient_id: "p1",
    full_name: "Maria",
    phone: "+5591988887777",
    cpf: "11122233396",
    rg: null,
    email: null,
    relationship: "mãe",
    is_financial: true,
    is_emergency_contact: true,
  });
  assert.equal(finalDraftUpdate().payload && (finalDraftUpdate().payload as { guardian_id: string }).guardian_id, "g-new");
});

test("validate: erro ao inserir responsavel aborta com mensagem de paciente salvo", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("guardians", "insert", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({ apply_guardian: "on", guardian_full_name: "Maria", guardian_phone: "91988887777" }));
  assert.deepEqual(r, { success: false, error: "Paciente salvo, mas houve erro ao salvar o responsável." });
  assert.equal(ctx.calls({ client: "admin", table: "registration_drafts", op: "update" }).length, 0);
});

test("validate: responsavel ja existente so atualiza campos preenchidos; erro vira aviso", async () => {
  programDraft({ patient_id: "p1", guardian_id: "g-old" });
  ctx.user.on("guardians", "update", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft(
    "d1",
    fd({ apply_guardian: "on", guardian_email: "m@x.com", guardian_full_name: "" }),
  );
  const upd = ctx.calls({ table: "guardians", op: "update" })[0];
  // o telefone cai no source_phone do rascunho quando o form nao traz
  assert.deepEqual(upd.payload, { phone: "+5591988887777", email: "m@x.com" });
  assert.deepEqual(r.success && r.warnings, ["Responsável já existia, mas alguns campos não puderam ser atualizados."]);
  assert.equal(ctx.calls({ table: "guardians", op: "insert" }).length, 0);
});

// --------------------------------------------------------------------------
// convênio e guia
// --------------------------------------------------------------------------

const INS = { apply_insurance: "on", insurer_id: "ins-1", insurance_card_number: "123", insurance_plan_name: "Plano X", insurance_card_valid_until: "31/12/2027" };

test("validate: convenio sem insurer_id nao grava nada de plano nem guia", async () => {
  programDraft({ patient_id: "p1" });
  await actions.validateRegistrationDraft("d1", fd({ apply_insurance: "on", apply_authorization: "on" }));
  assert.equal(ctx.calls({ table: "patient_insurance" }).length, 0);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

test("validate: cria vinculo de plano (nao particular) com validade da carteirinha convertida", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("patient_insurance", "select", { data: null });
  ctx.user.on("patient_insurance", "insert", { data: { id: "pi-new" } });
  await actions.validateRegistrationDraft("d1", fd(INS));
  const ins = ctx.calls({ table: "patient_insurance", op: "insert" })[0];
  assert.deepEqual(ins.payload, {
    patient_id: "p1",
    insurer_id: "ins-1",
    card_number: "123",
    plan_name: "Plano X",
    card_valid_until: "2027-12-31",
    is_private: false,
  });
});

test("validate: vinculo de plano existente so atualiza campos preenchidos", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-old" } });
  await actions.validateRegistrationDraft("d1", fd({ apply_insurance: "on", insurer_id: "ins-1", insurance_card_number: "999" }));
  const upd = ctx.calls({ table: "patient_insurance", op: "update" })[0];
  assert.deepEqual(upd.payload, { card_number: "999" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "pi-old"]);
  assert.equal(ctx.calls({ table: "patient_insurance", op: "insert" }).length, 0);
});

test("validate: erro ao vincular plano vira aviso e a guia nao e gravada", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("patient_insurance", "insert", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({ ...INS, apply_authorization: "on", authorization_procedure_code: "X", authorization_sessions_authorized: "5", authorization_valid_from: "01/01/2026", authorization_valid_to: "01/03/2026" }));
  assert.deepEqual(r.success && r.warnings, ["Não foi possível vincular o plano de saúde ao paciente."]);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

const AUTH_FORM = {
  ...INS,
  apply_authorization: "on",
  authorization_procedure_code: "50000470",
  authorization_sessions_authorized: "12",
  authorization_valid_from: "01/11/2026",
  authorization_valid_to: "31/12/2026",
  authorization_guide_number: "G-1",
  authorization_password: "S3NH4",
  authorization_password_valid_until: "15/12/2026",
};

function programPlan() {
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-old" } });
}

test("validate: guia simples grava uma linha ativa com datas ISO, senha e id da guia no rascunho", async () => {
  programDraft({ patient_id: "p1" });
  programPlan();
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  const r = await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.equal(r.success, true);
  const ins = ctx.calls({ table: "authorizations", op: "insert" })[0];
  assert.deepEqual(ins.payload, {
    patient_insurance_id: "pi-old",
    guide_number: "G-1",
    procedure_code: "50000470",
    sessions_authorized: 12,
    valid_from: "2026-11-01",
    valid_to: "2026-12-31",
    status: "ativa",
    authorization_password: "S3NH4",
    password_valid_until: "2026-12-15",
  });
  assert.equal((finalDraftUpdate().payload as { authorization_id: string }).authorization_id, "auth-1");
});

test("validate: guia com varias terapias do rascunho grava uma linha por procedimento", async () => {
  programDraft({
    patient_id: "p1",
    authorized_guide: { procedures: [{ code: "A1", description: "Fono", quantity: 4 }, { code: "B2", quantity: "8" }, { code: "", quantity: 3 }, { code: "C3", quantity: 0 }] },
  });
  programPlan();
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }, { id: "auth-b" }] });
  const r = await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.equal(r.success, true);
  const rows = ctx.calls({ table: "authorizations", op: "insert" })[0].payload as Array<Record<string, unknown>>;
  assert.deepEqual(rows.map((x) => [x.procedure_code, x.sessions_authorized]), [["A1", 4], ["B2", 8]]);
  assert.equal(rows[0].valid_from, "2026-11-01");
  assert.equal((finalDraftUpdate().payload as { authorization_id: string }).authorization_id, "auth-a");
});

test("validate: guia ja gravada na fila de pendencias (authorization_id) nao e inserida de novo", async () => {
  programDraft({ patient_id: "p1", authorization_id: "auth-existing" });
  programPlan();
  const r = await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.equal(r.success, true);
  assert.equal(ctx.calls({ table: "authorizations", op: "insert" }).length, 0);
  // e o id existente NAO e reescrito no update final
  assert.equal("authorization_id" in (finalDraftUpdate().payload as object), false);
});

test("validate: guia incompleta vira aviso de que faltou procedimento, sessoes ou vigencia", async () => {
  programDraft({ patient_id: "p1" });
  programPlan();
  const r = await actions.validateRegistrationDraft("d1", fd({ ...AUTH_FORM, authorization_sessions_authorized: "0" }));
  assert.deepEqual(r.success && r.warnings, ["Guia não cadastrada: faltou procedimento, sessões autorizadas ou vigência."]);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

test("validate: erro ao inserir guia simples ou multipla vira aviso", async () => {
  programDraft({ patient_id: "p1" });
  programPlan();
  ctx.user.on("authorizations", "insert", { error: { message: "x" } });
  const r1 = await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.deepEqual(r1.success && r1.warnings, ["Plano de saúde vinculado, mas não foi possível registrar a guia de autorização."]);

  ctx.reset();
  ctx.asRole("recepcao");
  programDraft({ patient_id: "p1", authorized_guide: { procedures: [{ code: "A1", quantity: 2 }] } });
  programPlan();
  ctx.user.on("authorizations", "insert", { data: [] });
  const r2 = await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.deepEqual(r2.success && r2.warnings, ["Plano de saúde vinculado, mas não foi possível registrar a guia de autorização."]);
});

test("validate: apply_authorization sem apply_insurance e ignorado", async () => {
  programDraft({ patient_id: "p1" });
  await actions.validateRegistrationDraft("d1", fd({ apply_authorization: "on", insurer_id: "ins-1", authorization_procedure_code: "X" }));
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

// --------------------------------------------------------------------------
// fusão, promoção e oferta (REGRA 3)
// --------------------------------------------------------------------------

test("validate: funde duplicata ANTES de promover/ofertar e usa o paciente resultante em tudo", async () => {
  programDraft({ patient_id: "p-dup", authorization_id: "auth-1" });
  fx.merged = () => "p-main";
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(merges, ["p-dup"]);
  assert.equal(r.success && r.patientId, "p-main");
  assert.deepEqual(offers, [{ patientId: "p-main", draftId: "d1" }]);
  const promote = ctx.calls({ table: "patients", op: "update" }).at(-1)!;
  assert.deepEqual(promote.payload, { status: "avaliacao" });
  assert.deepEqual(filterOf(promote, "eq", "id"), ["eq", "id", "p-main"]);
  assert.deepEqual(filterOf(promote, "in", "status"), ["in", "status", ["interessado", "aguardando"]]);
  assert.ok(index((e) => e.kind === "merge") < index((e) => e.kind === "offer"));
  assert.ok(index((e) => e.kind === "db" && (e as Call).table === "patients" && (e as Call).op === "update") < index((e) => e.kind === "offer"));
  assert.equal((finalDraftUpdate().payload as { patient_id: string }).patient_id, "p-main");
  assert.ok(ctx.revalidated.includes("/recepcao/pacientes/p-main"));
});

test("validate (REGRA 3): paciente ja validado com guia no rascunho recebe UMA oferta; oferta 'duplicate' nao vira aviso nem 2a mensagem", async () => {
  programDraft({ patient_id: "p1", authorization_id: "auth-1" });
  fx.offer = async () => ({ status: "duplicate", offerId: "o-existing" });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, []);
  assert.equal(offers.length, 1);
  // oferta ja avisou a familia: o "cadastro conferido" nao e enviado
  assert.equal(sent.length, 0);
});

test("validate (REGRA 3): guia gravada agora (authorizationId) dispara promocao e oferta uma vez", async () => {
  programDraft({ patient_id: "p1" });
  programPlan();
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  await actions.validateRegistrationDraft("d1", fd(AUTH_FORM));
  assert.equal(offers.length, 1);
  assert.deepEqual(offers[0], { patientId: "p1", draftId: "d1" });
  assert.equal(sent.length, 0);
});

test("validate: oferta recusada (sem horarios, sem telefone...) vira aviso com o motivo e o cadastro e conferido mesmo assim", async () => {
  programDraft({ patient_id: "p1", authorization_id: "auth-1" });
  fx.offer = async () => ({ status: "no_slots", error: "Sem horários livres." });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, ["Oferta automática de horários não enviada: Sem horários livres."]);
  assert.equal(finalDraftUpdate().payload && (finalDraftUpdate().payload as { status: string }).status, "validated");
  // oferta nao chegou na familia: a mensagem de cadastro conferido sai
  assert.equal(sent.length, 1);
  assert.match(sent[0].message, /conferido pela recepção/);
});

test("validate: excecao na oferta e engolida (console.error) e vira aviso; cadastro segue validado", async () => {
  programDraft({ patient_id: "p1", authorization_id: "auth-1" });
  fx.offer = async () => {
    throw new Error("boom");
  };
  const errors = mock.method(console, "error", () => {});
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, ["Oferta automática de horários não enviada. Avise a família pelo WhatsApp."]);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal((finalDraftUpdate().payload as { status: string }).status, "validated");
  errors.mock.restore();
});

test("validate: sem guia nao ha promocao nem oferta", async () => {
  programDraft({ patient_id: "p1" });
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal(offers.length, 0);
  assert.equal(ctx.calls({ table: "patients", op: "update" }).length, 0);
});

// --------------------------------------------------------------------------
// arquivos
// --------------------------------------------------------------------------

test("validate: arquivo do portal (document_id) so troca categoria e marca revisao", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", {
    data: [{ id: "f1", storage_path: "drafts/d1/a.pdf", mime_type: "application/pdf", document_id: "doc-1", detected_type: "laudo" }],
  });
  const r = await actions.validateRegistrationDraft("d1", fd({ file_category_f1: "autorizacao" }));
  assert.deepEqual(r.success && r.warnings, []);
  const upd = ctx.calls({ client: "user", table: "documents", op: "update" })[0];
  assert.deepEqual(upd.payload, { category: "autorizacao", reviewed_at: NOW, reviewed_by: "user-1" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "doc-1"]);
  assert.equal(ctx.events("storage").length, 0);
});

test("validate: erro ao categorizar arquivo do portal vira aviso e segue", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", { data: [{ id: "f1", storage_path: "x", document_id: "doc-1", detected_type: null }] });
  ctx.user.on("documents", "update", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, ["Não foi possível categorizar um dos arquivos enviados pelo portal."]);
});

test("validate: arquivo do WhatsApp e copiado para <paciente>/<uuid>/<nome>, vira documents e o vinculo volta ao arquivo", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", {
    data: [{ id: "f1", storage_path: "drafts/d1/foto.jpg", mime_type: "image/jpeg", document_id: null, detected_type: "carteirinha" }],
  });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, []);
  const copy = ctx.events("storage")[0] as unknown as { op: string; args: [string, string] };
  assert.equal(copy.op, "copy");
  assert.equal(copy.args[0], "drafts/d1/foto.jpg");
  const m = copy.args[1].match(/^p1\/([0-9a-f-]{36})\/foto\.jpg$/);
  assert.ok(m, copy.args[1]);
  const ins = ctx.calls({ client: "user", table: "documents", op: "insert" })[0];
  assert.deepEqual(ins.payload, {
    id: m![1],
    patient_id: "p1",
    category: "carteirinha",
    storage_path: copy.args[1],
    uploaded_by: "user-1",
    shared_with_family: false,
    reviewed_at: NOW,
    reviewed_by: "user-1",
    note: "Enviado por WhatsApp — cadastro assistido por IA",
  });
  const back = ctx.calls({ client: "admin", table: "registration_draft_files", op: "update" })[0];
  assert.deepEqual(back.payload, { document_id: m![1] });
  assert.deepEqual(filterOf(back, "eq", "id"), ["eq", "id", "f1"]);
});

test("validate: categoria do arquivo cai em 'outro' sem escolha nem tipo detectado", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", { data: [{ id: "f1", storage_path: "drafts/d1/x", document_id: null, detected_type: null }] });
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal((ctx.calls({ table: "documents", op: "insert" })[0].payload as { category: string }).category, "outro");
});

test("validate: falha ao copiar no Storage vira aviso e nao grava documents", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", { data: [{ id: "f1", storage_path: "drafts/d1/x", document_id: null, detected_type: "laudo" }] });
  ctx.admin.onStorage("copy", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, ["Não foi possível anexar um dos arquivos enviados pelo WhatsApp."]);
  assert.equal(ctx.calls({ table: "documents" }).length, 0);
});

test("validate: falha ao inserir documents desfaz a copia no Storage e avisa", async () => {
  programDraft({ patient_id: "p1" });
  ctx.admin.on("registration_draft_files", "select", { data: [{ id: "f1", storage_path: "drafts/d1/x", document_id: null, detected_type: "laudo" }] });
  ctx.user.on("documents", "insert", { error: { message: "x" } });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r.success && r.warnings, ["Não foi possível salvar um dos arquivos enviados pelo WhatsApp."]);
  const [copy, remove] = ctx.events("storage") as unknown as Array<{ op: string; args: unknown[] }>;
  assert.equal(copy.op, "copy");
  assert.equal(remove.op, "remove");
  assert.deepEqual(remove.args[0], [(copy.args as string[])[1]]);
  assert.equal(ctx.calls({ table: "registration_draft_files", op: "update" }).length, 0);
});

// --------------------------------------------------------------------------
// fechamento do rascunho, auditoria, WhatsApp
// --------------------------------------------------------------------------

test("validate: fecha o rascunho como validated com autor, data, paciente e responsavel, e audita", async () => {
  programDraft({ patient_id: "p1", guardian_id: "g1" });
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.deepEqual(r, { success: true, patientId: "p1", warnings: [] });
  assert.deepEqual(finalDraftUpdate().payload, {
    status: "validated",
    validated_at: NOW,
    validated_by: "user-1",
    patient_id: "p1",
    guardian_id: "g1",
  });
  const audit = ctx.calls({ client: "admin", table: "audit_log", op: "insert" })[0];
  assert.deepEqual(audit.payload, {
    table_name: "registration_drafts",
    row_id: "d1",
    action: "draft_validated",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { patient_id: "p1", warnings: [] },
  });
  assert.deepEqual(ctx.revalidated, ["/recepcao", "/recepcao/pre-cadastros", "/recepcao/pacientes/p1", "/recepcao/pacientes/pendencias"]);
});

test("validate: avisos entram no audit_log", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("patients", "update", { error: { message: "x" } });
  await actions.validateRegistrationDraft("d1", fd({ apply_address: "on" }));
  const audit = ctx.calls({ table: "audit_log", op: "insert" })[0];
  assert.deepEqual((audit.payload as { after: unknown }).after, { patient_id: "p1", warnings: ["Não foi possível salvar o endereço."] });
});

test("validate: com janela de 24h aberta avisa a familia com o nome da crianca", async () => {
  programDraft({ patient_id: "p1" });
  ctx.user.on("patients", "select", { data: { full_name: "Davi Átila" } });
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "+5591988887777");
  assert.match(sent[0].message, /Cadastro de \*Davi Átila\* conferido pela recepção/);
});

test("validate: sem nome do paciente usa 'seu(sua) filho(a)'", async () => {
  programDraft({ patient_id: "p1" });
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.match(sent[0].message, /\*seu\(sua\) filho\(a\)\*/);
});

test("validate: janela fechada, sem telefone ou oferta ja enviada = nenhuma mensagem livre", async () => {
  programDraft({ patient_id: "p1" });
  fx.windowOpen = false;
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal(sent.length, 0);

  ctx.reset();
  ctx.asRole("recepcao");
  fx.windowOpen = true;
  programDraft({ patient_id: "p1", source_phone: null });
  await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal(sent.length, 0);
});

test("validate: falha no envio do WhatsApp e engolida e o resultado continua sucesso", async () => {
  programDraft({ patient_id: "p1" });
  fx.whatsappFail = true;
  const r = await actions.validateRegistrationDraft("d1", fd({}));
  assert.equal(r.success, true);
});

// --------------------------------------------------------------------------
// rejectRegistrationDraft (inclui rejeicao por duplicidade - REGRA 3)
// --------------------------------------------------------------------------

test("reject: sem permissao, sem sessao ou rascunho inexistente", async () => {
  ctx.reset();
  ctx.asRole("responsavel");
  assert.deepEqual(await actions.rejectRegistrationDraft("d1", "x"), { success: false, error: "Você não tem permissão para esta ação." });

  ctx.reset();
  ctx.user.user = null;
  assert.deepEqual(await actions.rejectRegistrationDraft("d1", "x"), { success: false, error: "Sessão expirada. Faça login de novo." });

  ctx.reset();
  ctx.asRole("recepcao");
  assert.deepEqual(await actions.rejectRegistrationDraft("d1", "x"), { success: false, error: "Rascunho não encontrado." });
  assert.equal(ctx.calls({ client: "admin" }).length, 0);
});

test("reject: marca rejected com autor, data e motivo; grava auditoria", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "clinic-1", source_phone: null } });
  const r = await actions.rejectRegistrationDraft("d1", "Documento ilegível");
  assert.deepEqual(r, { success: true });
  const upd = ctx.calls({ client: "admin", table: "registration_drafts", op: "update" })[0];
  assert.deepEqual(upd.payload, { status: "rejected", rejected_at: NOW, rejected_by: "user-1", reject_reason: "Documento ilegível" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "d1"]);
  const audit = ctx.calls({ table: "audit_log", op: "insert" })[0];
  assert.deepEqual(audit.payload, {
    table_name: "registration_drafts",
    row_id: "d1",
    action: "draft_rejected",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { reason: "Documento ilegível" },
  });
  assert.deepEqual(ctx.revalidated, ["/recepcao/pacientes/pendencias"]);
});

test("reject: motivo vazio grava reject_reason null", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: null } });
  await actions.rejectRegistrationDraft("d1", "");
  assert.equal((ctx.calls({ table: "registration_drafts", op: "update" })[0].payload as { reject_reason: null }).reject_reason, null);
});

test("reject: apaga do Storage so arquivos sem document_id (LGPD); documentos do portal ficam", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: null } });
  ctx.admin.on("registration_draft_files", "select", {
    data: [
      { storage_path: "drafts/d1/a.jpg", document_id: null },
      { storage_path: "p1/doc/b.pdf", document_id: "doc-1" },
      { storage_path: "drafts/d1/c.jpg", document_id: null },
    ],
  });
  await actions.rejectRegistrationDraft("d1", "x");
  const storage = ctx.events("storage") as unknown as Array<{ op: string; args: unknown[] }>;
  assert.equal(storage.length, 1);
  assert.deepEqual(storage[0].args[0], ["drafts/d1/a.jpg", "drafts/d1/c.jpg"]);
  // remocao acontece antes de marcar como rejeitado
  assert.ok(index((e) => e.kind === "storage") < index((e) => e.kind === "db" && (e as Call).op === "update"));
});

test("reject: sem arquivos de rascunho nao chama o Storage", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: null } });
  ctx.admin.on("registration_draft_files", "select", { data: [{ storage_path: "p/x", document_id: "doc" }] });
  await actions.rejectRegistrationDraft("d1", "x");
  assert.equal(ctx.events("storage").length, 0);
});

test("reject: avisa a familia por WhatsApp com o motivo e pedido de reenvio", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: "+5591911112222" } });
  await actions.rejectRegistrationDraft("d1", "foto cortada");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "+5591911112222");
  assert.match(sent[0].message, /Não conseguimos aproveitar os documentos enviados: foto cortada Se puder, reenvie/);
});

test("reject: sem motivo a mensagem termina com ponto, sem dois-pontos", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: "+5591911112222" } });
  await actions.rejectRegistrationDraft("d1", "");
  assert.match(sent[0].message, /enviados\. Se puder, reenvie/);
});

test("reject: falha no WhatsApp e engolida", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: "+5591911112222" } });
  fx.whatsappFail = true;
  assert.deepEqual(await actions.rejectRegistrationDraft("d1", "x"), { success: true });
});

test("reject (REGRA 3): rascunho redundante rejeitado por duplicidade guarda o motivo explicito e fica rejected (nao vira processo paralelo)", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d-dup", clinic_id: "c", source_phone: null } });
  const reason = "Duplicidade: paciente já validado com 1ª avaliação em andamento";
  const r = await actions.rejectRegistrationDraft("d-dup", reason);
  assert.deepEqual(r, { success: true });
  const upd = ctx.calls({ client: "admin", table: "registration_drafts", op: "update" })[0];
  const payload = upd.payload as { status: string; reject_reason: string };
  assert.equal(payload.status, "rejected");
  assert.equal(payload.reject_reason, reason);
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "d-dup"]);
  // nenhuma escrita em autorizacoes/pacientes/agenda
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
  assert.equal(offers.length, 0);
});

test("reject: PINADO: a action nao detecta duplicidade sozinha; o motivo e texto livre do chamador e o responsavel ainda recebe o pedido de 'reenvie os documentos', mesmo quando o motivo e duplicidade", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d-dup", clinic_id: "c", source_phone: "+5591911112222" } });
  await actions.rejectRegistrationDraft("d-dup", "Duplicidade: já existe processo ativo");
  assert.match(sent[0].message, /reenvie com boa iluminação/);
});

test("reject: PINADO: o texto livre e enviado sem checar a janela de 24h do WhatsApp (ao contrario da conferencia)", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", clinic_id: "c", source_phone: "+5591911112222" } });
  fx.windowOpen = false;
  await actions.rejectRegistrationDraft("d1", "x");
  assert.equal(sent.length, 1);
});

// --------------------------------------------------------------------------
// reprocessRegistrationDraft e getDraftFileUrl
// --------------------------------------------------------------------------

test("reprocess: sem permissao e rascunho inexistente", async () => {
  ctx.reset();
  ctx.asRole("responsavel");
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: false, error: "Você não tem permissão para esta ação." });
  ctx.reset();
  ctx.asRole("recepcao");
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: false, error: "Rascunho não encontrado." });
  assert.equal(claims.length, 0);
});

test("reprocess: sucesso chama o processamento com o draftId e revalida a tela do rascunho", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1" } });
  fx.claim = async () => [{ status: "extracted" }];
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: true });
  assert.deepEqual(claims, [{ draftId: "d1" }]);
  assert.deepEqual(ctx.revalidated, ["/recepcao/pre-cadastros/d1"]);
});

test("reprocess: falha mostra o erro do processamento, ou mensagem padrao sem resultado", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1" } });
  fx.claim = async () => [{ status: "failed", error: "Gemini fora do ar" }];
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: false, error: "Gemini fora do ar" });
  fx.claim = async () => [{ status: "failed" }];
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: false, error: "Não foi possível reprocessar agora." });
  fx.claim = async () => [];
  assert.deepEqual(await actions.reprocessRegistrationDraft("d1"), { success: false, error: "Não foi possível reprocessar agora." });
  assert.equal(ctx.revalidated.length, 0);
});

test("getDraftFileUrl: sem permissao, sem sessao, arquivo inexistente", async () => {
  ctx.reset();
  ctx.asRole("responsavel");
  assert.equal((await actions.getDraftFileUrl("f1")).success, false);
  ctx.reset();
  ctx.user.user = null;
  assert.deepEqual(await actions.getDraftFileUrl("f1"), { success: false, error: "Sessão expirada. Faça login de novo." });
  ctx.reset();
  ctx.asRole("recepcao");
  assert.deepEqual(await actions.getDraftFileUrl("f1"), { success: false, error: "Arquivo não encontrado." });
});

test("getDraftFileUrl: assina o caminho com o TTL padrao e audita o download com a clinica (relacao como objeto ou lista)", async () => {
  ctx.user.on("registration_draft_files", "select", {
    data: { id: "f1", storage_path: "drafts/d1/a.jpg", draft_id: "d1", registration_drafts: { clinic_id: "clinic-1" } },
  });
  const r = await actions.getDraftFileUrl("f1");
  assert.deepEqual(r, { success: true, url: `https://signed.example/drafts/d1/a.jpg?ttl=${SIGNED_URL_TTL_SECONDS}` });
  const audit = ctx.calls({ table: "audit_log", op: "insert" })[0];
  assert.deepEqual(audit.payload, { table_name: "registration_draft_files", row_id: "f1", action: "download", actor_id: "user-1", clinic_id: "clinic-1" });

  ctx.reset();
  ctx.asRole("recepcao");
  ctx.user.on("registration_draft_files", "select", {
    data: { id: "f1", storage_path: "p", draft_id: "d1", registration_drafts: [{ clinic_id: "clinic-2" }] },
  });
  await actions.getDraftFileUrl("f1");
  assert.equal((ctx.calls({ table: "audit_log", op: "insert" })[0].payload as { clinic_id: string }).clinic_id, "clinic-2");

  ctx.reset();
  ctx.asRole("recepcao");
  ctx.user.on("registration_draft_files", "select", { data: { id: "f1", storage_path: "p", draft_id: "d1", registration_drafts: null } });
  await actions.getDraftFileUrl("f1");
  assert.equal((ctx.calls({ table: "audit_log", op: "insert" })[0].payload as { clinic_id: null }).clinic_id, null);
});

test("getDraftFileUrl: falha ao assinar nao audita", async () => {
  ctx.user.on("registration_draft_files", "select", { data: { id: "f1", storage_path: "p", draft_id: "d1", registration_drafts: null } });
  ctx.admin.onStorage("createSignedUrl", { data: null, error: { message: "x" } });
  assert.deepEqual(await actions.getDraftFileUrl("f1"), { success: false, error: "Não foi possível gerar o link do arquivo." });
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
});
