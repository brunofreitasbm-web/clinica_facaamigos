// Caracterização de app/recepcao/pacientes/pendencias/draft-pipeline-actions.ts
// (etapas 2, 3 e 4 do contato + vínculo de rascunho órfão, REGRA 3 do AGENTS.md).
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { installCommonMocks, filterOf, type Call } from "./helpers/acolhimento-drafts-fake-supabase.ts";

const ctx = installCommonMocks();

const fx = {
  offer: (async () => ({ status: "sent", offerId: "o1" })) as (p: unknown) => Promise<unknown>,
  extract: (async () => ({ text: ["a".repeat(40)] })) as (b: Uint8Array) => Promise<{ text: unknown }>,
};
const offers: unknown[] = [];
const claims: unknown[] = [];
const parsed: string[] = [];

mock.module("@/lib/evaluation-offer", {
  namedExports: {
    startEvaluationOffer: async (p: unknown) => {
      ctx.log.push({ kind: "offer", p });
      offers.push(p);
      return fx.offer(p);
    },
  },
});
mock.module("@/lib/registration-drafts-process", {
  namedExports: {
    claimAndProcessDrafts: async (p: unknown) => {
      claims.push(p);
      return [];
    },
  },
});
mock.module("unpdf", { namedExports: { extractText: (b: Uint8Array) => fx.extract(b) } });
mock.module("@/lib/authorized-guide-parser", {
  namedExports: {
    parseAuthorizedGuideText: (t: string) => {
      parsed.push(t);
      return { guideNumber: "G-PARSED" };
    },
  },
});

const actions = await import("../app/recepcao/pacientes/pendencias/draft-pipeline-actions.ts");
const { CLINIC_TIMEZONE } = await import("@/lib/constants");

const NOW = "2026-11-28T12:00:00.000Z";
const TODAY = "2026-11-28";
const PIPELINE_PATHS = ["/recepcao", "/recepcao/pacientes/pendencias", "/supervisao"];

beforeEach(() => {
  ctx.reset();
  fx.offer = async () => ({ status: "sent", offerId: "o1" });
  fx.extract = async () => ({ text: ["a".repeat(40)] });
  offers.length = 0;
  claims.length = 0;
  parsed.length = 0;
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
});
after(() => {
  mock.timers.reset();
  mock.reset();
});

/** Programa selects de registration_drafts diferenciando-os pelas colunas pedidas. */
function drafts(byColumns: Record<string, unknown>) {
  ctx.user.on("registration_drafts", "select", (call: Call) => {
    for (const [prefix, data] of Object.entries(byColumns)) if ((call.select ?? "").startsWith(prefix)) return { data };
    return { data: null };
  });
}

const PHONE = "+5591988887777";
const ISO_FUTURE = "2026-12-31";

function unauth() {
  ctx.user.user = null;
}
const SESSION_ERR = { success: false, error: "Sessão expirada. Faça login de novo." };

// --------------------------------------------------------------------------
// parseAuthorizedGuidePdf
// --------------------------------------------------------------------------

function pdfForm(file: unknown) {
  const f = new FormData();
  if (file) f.set("file", file as Blob);
  return f;
}
const pdf = (name = "guia.pdf", type = "application/pdf", size = 100) => new File([new Uint8Array(size)], name, { type });

test("parseAuthorizedGuidePdf: exige sessao, arquivo, tamanho e tipo PDF", async () => {
  unauth();
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf())), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(null)), { success: false, error: "Escolha o PDF da guia autorizada." });
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf("g.pdf", "application/pdf", 0))), { success: false, error: "Escolha o PDF da guia autorizada." });
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf("g.pdf", "application/pdf", 10 * 1024 * 1024 + 1))), { success: false, error: "O PDF passa de 10 MB." });
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf("g.png", "image/png"))), { success: false, error: "Envie a guia em PDF." });
});

test("parseAuthorizedGuidePdf: aceita .pdf mesmo sem mime e junta paginas com quebra de linha", async () => {
  fx.extract = async () => ({ text: ["pagina um ".repeat(3), "pagina dois"] });
  const r = await actions.parseAuthorizedGuidePdf(pdfForm(pdf("GUIA.PDF", "")));
  assert.deepEqual(r, { success: true, guide: { guideNumber: "G-PARSED" } });
  assert.equal(parsed[0], "pagina um pagina um pagina um \npagina dois");
});

test("parseAuthorizedGuidePdf: texto string unica tambem vale; ate 10 MB exatos passa", async () => {
  fx.extract = async () => ({ text: "x".repeat(25) });
  const r = await actions.parseAuthorizedGuidePdf(pdfForm(pdf("g.pdf", "application/pdf", 10 * 1024 * 1024)));
  assert.equal(r.success, true);
  assert.equal(parsed[0], "x".repeat(25));
});

test("parseAuthorizedGuidePdf: PDF imagem (menos de 20 caracteres) e erro de leitura viram mensagem para preencher a mao", async () => {
  fx.extract = async () => ({ text: ["   curto   "] });
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf())), { success: false, error: "Esse PDF é imagem (sem texto). Preencha os campos à mão." });
  fx.extract = async () => ({ text: null });
  assert.equal((await actions.parseAuthorizedGuidePdf(pdfForm(pdf()))).success, false);
  fx.extract = async () => {
    throw new Error("pdf corrompido");
  };
  assert.deepEqual(await actions.parseAuthorizedGuidePdf(pdfForm(pdf())), { success: false, error: "Não consegui ler esse PDF. Preencha os campos à mão." });
  assert.equal(ctx.calls({}).length, 0);
});

// --------------------------------------------------------------------------
// extractDraftOnDemand
// --------------------------------------------------------------------------

test("extractDraftOnDemand: sem sessao e contato inexistente", async () => {
  unauth();
  assert.deepEqual(await actions.extractDraftOnDemand("d1"), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.extractDraftOnDemand("d1"), { success: false, error: "Contato não encontrado." });
});

test("extractDraftOnDemand: pending/failed com arquivo e tentativas sobrando dispara o processamento e revalida", async () => {
  for (const status of ["pending", "failed"]) {
    ctx.reset();
    claims.length = 0;
    ctx.user.on("registration_drafts", "select", { data: { id: "d1", status, attempts: 2, registration_draft_files: [{ count: 1 }] } });
    assert.deepEqual(await actions.extractDraftOnDemand("d1"), { success: true });
    assert.deepEqual(claims, [{ draftId: "d1" }]);
    assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
  }
});

test("extractDraftOnDemand: nao processa se status ja avancou, sem arquivo ou com 3 tentativas (e nao revalida)", async () => {
  const cases = [
    { status: "extracted", attempts: 0, registration_draft_files: [{ count: 2 }] },
    { status: "pending", attempts: 0, registration_draft_files: [{ count: 0 }] },
    { status: "pending", attempts: 3, registration_draft_files: [{ count: 1 }] },
    { status: "pending", attempts: 0, registration_draft_files: null },
    { status: "pending", attempts: 0, registration_draft_files: [] },
  ];
  for (const row of cases) {
    ctx.reset();
    ctx.user.on("registration_drafts", "select", { data: { id: "d1", ...row } });
    assert.deepEqual(await actions.extractDraftOnDemand("d1"), { success: true });
  }
  assert.equal(claims.length, 0);
  assert.equal(ctx.revalidated.length, 0);
});

// --------------------------------------------------------------------------
// etapa 2: markGuideSent / undoGuideSent
// --------------------------------------------------------------------------

test("markGuideSent: grava data e autor da etapa 2 e revalida", async () => {
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
  assert.deepEqual(await actions.markGuideSent("d1"), { success: true });
  const upd = ctx.calls({ table: "registration_drafts", op: "update" })[0];
  assert.deepEqual(upd.payload, { guide_sent_at: NOW, guide_sent_by: "user-1" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "d1"]);
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
});

test("markGuideSent: sem sessao, erro ou nenhuma linha atualizada", async () => {
  unauth();
  assert.deepEqual(await actions.markGuideSent("d1"), SESSION_ERR);
  const failure = { success: false, error: "Não foi possível registrar o envio da guia. Tente de novo." };
  ctx.reset();
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.markGuideSent("d1"), failure);
  ctx.reset();
  ctx.user.on("registration_drafts", "update", { data: [] });
  assert.deepEqual(await actions.markGuideSent("d1"), failure);
  ctx.reset();
  assert.deepEqual(await actions.markGuideSent("d1"), failure);
  assert.equal(ctx.revalidated.length, 0);
});

test("undoGuideSent: bloqueia se o plano ja respondeu ou foi dispensado", async () => {
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", plan_authorized_at: NOW, authorization_waived: false } });
  const blocked = { success: false, error: "Desfaça a autorização do plano antes de desfazer o envio da guia." };
  assert.deepEqual(await actions.undoGuideSent("d1"), blocked);
  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", plan_authorized_at: null, authorization_waived: true } });
  assert.deepEqual(await actions.undoGuideSent("d1"), blocked);
  assert.equal(ctx.calls({ op: "update" }).length, 0);
});

test("undoGuideSent: sem sessao, contato inexistente, erro e sucesso", async () => {
  unauth();
  assert.deepEqual(await actions.undoGuideSent("d1"), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.undoGuideSent("d1"), { success: false, error: "Contato não encontrado." });
  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", plan_authorized_at: null, authorization_waived: false } });
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.undoGuideSent("d1"), { success: false, error: "Não foi possível desfazer. Tente de novo." });
  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", plan_authorized_at: null, authorization_waived: false } });
  assert.deepEqual(await actions.undoGuideSent("d1"), { success: true });
  assert.deepEqual(ctx.calls({ op: "update" })[0].payload, { guide_sent_at: null, guide_sent_by: null });
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
});

// --------------------------------------------------------------------------
// etapa 3: registerAuthorizedGuide
// --------------------------------------------------------------------------

const INPUT = { guideNumber: "  G-77 ", validTo: ISO_FUTURE, procedures: [{ code: "A1", description: "Fono", quantity: 4 }] };

function programRegister(draft: Record<string, unknown>, extra: { plans?: unknown[]; extracted?: unknown } = {}) {
  drafts({
    "id, patient_id, authorization_id": { id: "d1", patient_id: null, authorization_id: null, scheduling_enabled_at: null, guide_sent_at: null, ...draft },
    "source_phone, extracted": { source_phone: PHONE, extracted: extra.extracted ?? null },
  });
  ctx.user.on("patient_insurance", "select", { data: extra.plans ?? [] });
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
}

function draftUpdates() {
  return ctx.calls({ client: "user", table: "registration_drafts", op: "update" });
}

test("registerAuthorizedGuide: sem sessao e contato inexistente", async () => {
  unauth();
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), { success: false, error: "Contato não encontrado." });
});

test("registerAuthorizedGuide: guia ja gravada no prontuario bloqueia sem gravar nada", async () => {
  programRegister({ patient_id: "p1", authorization_id: "auth-0" });
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), {
    success: false,
    error: "A guia já foi gravada no prontuário — ajuste ou cancele por lá.",
  });
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
  assert.equal(draftUpdates().length, 0);
});

test("registerAuthorizedGuide: paciente com UM plano grava uma linha ativa por procedimento com saldo proprio", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }, { id: "auth-b" }] });
  const r = await actions.registerAuthorizedGuide("d1", {
    guideNumber: "G-77",
    validTo: ISO_FUTURE,
    procedures: [
      { code: " A1 ", description: " Fono ", quantity: 4.9 },
      { code: "", description: "Terapia ocupacional", quantity: 0 },
      { code: "B2", description: "", quantity: Number.NaN },
      { code: "", description: "", quantity: 9 },
    ],
  });
  assert.deepEqual(r, { success: true, note: undefined });
  const ins = ctx.calls({ table: "authorizations", op: "insert" })[0];
  const rows = ins.payload as Array<Record<string, unknown>>;
  assert.deepEqual(
    rows.map((x) => [x.procedure_code, x.sessions_authorized]),
    [["A1", 4], ["AVAL", 1], ["B2", 1]],
  );
  assert.deepEqual(rows[0], {
    patient_insurance_id: "pi-1",
    guide_number: "G-77",
    procedure_code: "A1",
    sessions_authorized: 4,
    valid_from: TODAY,
    valid_to: ISO_FUTURE,
    password_valid_until: ISO_FUTURE,
    status: "ativa",
    approved_at: NOW,
  });
  const plans = ctx.calls({ table: "patient_insurance", op: "select" })[0];
  assert.deepEqual(filterOf(plans, "eq", "patient_id"), ["eq", "patient_id", "p1"]);
  assert.deepEqual(filterOf(plans, "eq", "is_private"), ["eq", "is_private", false]);
});

test("registerAuthorizedGuide: grava o contato com etapa 2 preenchida junto, guia consolidada e id da primeira linha", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }, { id: "auth-b" }] });
  await actions.registerAuthorizedGuide("d1", {
    guideNumber: "G-77",
    validTo: ISO_FUTURE,
    procedures: [{ code: "A1", description: "Fono", quantity: 4 }, { code: "B2", description: "TO", quantity: 6 }],
  });
  const upd = draftUpdates()[0];
  assert.deepEqual(upd.payload, {
    guide_sent_at: NOW,
    guide_sent_by: "user-1",
    plan_authorized_at: NOW,
    plan_authorized_by: "user-1",
    authorization_waived: false,
    authorized_guide: {
      guide_number: "G-77",
      procedure_code: "A1",
      sessions_authorized: 10,
      valid_from: TODAY,
      valid_to: ISO_FUTURE,
      authorization_password: null,
      password_valid_until: ISO_FUTURE,
      procedures: [
        { code: "A1", description: "Fono", quantity: 4 },
        { code: "B2", description: "TO", quantity: 6 },
      ],
    },
    authorization_id: "auth-a",
  });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "d1"]);
});

test("registerAuthorizedGuide: etapa 2 ja preenchida nao e sobrescrita", async () => {
  programRegister({ patient_id: null, guide_sent_at: "2026-11-01T00:00:00Z" });
  await actions.registerAuthorizedGuide("d1", INPUT);
  const payload = draftUpdates()[0].payload as Record<string, unknown>;
  assert.equal("guide_sent_at" in payload, false);
  assert.equal("guide_sent_by" in payload, false);
  assert.equal(payload.plan_authorized_at, NOW);
});

test("registerAuthorizedGuide: numero da guia vazio gera AUT- + 6 ultimos digitos do relogio", async () => {
  programRegister({ patient_id: null });
  await actions.registerAuthorizedGuide("d1", { ...INPUT, guideNumber: "   " });
  const guide = (draftUpdates()[0].payload as { authorized_guide: { guide_number: string } }).authorized_guide;
  assert.equal(guide.guide_number, `AUT-${Date.parse(NOW).toString().slice(-6)}`);
});

test("registerAuthorizedGuide: sem procedimentos vira 1 sessao de '1ª Avaliação Global' (AVAL)", async () => {
  programRegister({ patient_id: null });
  await actions.registerAuthorizedGuide("d1", { ...INPUT, procedures: [] });
  const guide = (draftUpdates()[0].payload as { authorized_guide: { procedures: unknown; sessions_authorized: number; procedure_code: string } }).authorized_guide;
  assert.deepEqual(guide.procedures, [{ code: "AVAL", description: "1ª Avaliação Global", quantity: 1 }]);
  assert.equal(guide.sessions_authorized, 1);
  assert.equal(guide.procedure_code, "AVAL");
});

test("registerAuthorizedGuide: PINADO: a validade calculada (padrao +60 dias) nunca e usada; o contato e as guias guardam o validTo CRU do formulario, mesmo vazio ou no passado", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }] });
  await actions.registerAuthorizedGuide("d1", { ...INPUT, validTo: "" });
  const rows = ctx.calls({ table: "authorizations", op: "insert" })[0].payload as Array<{ valid_to: string; password_valid_until: string }>;
  assert.equal(rows[0].valid_to, "");
  assert.equal(rows[0].password_valid_until, "");
  const guide = (draftUpdates()[0].payload as { authorized_guide: { valid_to: string } }).authorized_guide;
  assert.equal(guide.valid_to, "");
});

test("registerAuthorizedGuide: paciente com mais de um plano (ou nenhum) guarda a guia no contato e devolve a nota para vincular o plano", async () => {
  const note = "Guia guardada no contato — vincule o plano no prontuário para ela valer como guia ativa.";
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }, { id: "pi-2" }] });
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), { success: true, note });
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
  assert.equal((draftUpdates()[0].payload as { authorization_id: unknown }).authorization_id, null);

  ctx.reset();
  programRegister({ patient_id: "p1" }, { plans: [] });
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), { success: true, note });
});

test("registerAuthorizedGuide: contato SEM paciente guarda a guia, sem nota e sem promover ninguem", async () => {
  programRegister({ patient_id: null });
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), { success: true, note: undefined });
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
});

test("registerAuthorizedGuide: erro ao gravar a guia no prontuario aborta e NAO marca o contato como autorizado", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { error: { message: "x" } });
  assert.deepEqual(await actions.registerAuthorizedGuide("d1", INPUT), { success: false, error: "Não foi possível gravar a guia no prontuário." });
  assert.equal(draftUpdates().length, 0);
  ctx.reset();
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [] });
  assert.equal((await actions.registerAuthorizedGuide("d1", INPUT)).success, false);
});

test("registerAuthorizedGuide: PINADO: se o update do contato falha DEPOIS de inserir a guia, a guia ja gravada fica (sem desfazer) e o usuario so ve 'tente de novo'", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }] });
  ctx.user.responders.delete("registration_drafts:update");
  ctx.user.on("registration_drafts", "update", { data: [] });
  const r = await actions.registerAuthorizedGuide("d1", INPUT);
  assert.deepEqual(r, { success: false, error: "Não foi possível registrar a autorização. Tente de novo." });
  assert.equal(ctx.calls({ table: "authorizations", op: "insert" }).length, 1);
  assert.equal(ctx.calls({ table: "authorizations", op: "delete" }).length, 0);
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
});

test("registerAuthorizedGuide: promove interessado/aguardando a paciente (avaliacao) depois de gravar o contato; revalida", async () => {
  programRegister({ patient_id: "p1" }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-a" }] });
  await actions.registerAuthorizedGuide("d1", INPUT);
  const promote = ctx.calls({ table: "patients", op: "update" })[0];
  assert.deepEqual(promote.payload, { status: "avaliacao" });
  assert.deepEqual(filterOf(promote, "in", "status"), ["in", "status", ["interessado", "aguardando"]]);
  const order = ctx.log.map((e) => (e.kind === "db" ? `${(e as Call).table}:${(e as Call).op}` : e.kind));
  assert.ok(order.indexOf("authorizations:insert") < order.indexOf("registration_drafts:update"));
  assert.ok(order.lastIndexOf("registration_drafts:update") < order.indexOf("patients:update"));
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
  // registrar a guia NAO dispara a oferta (isso e da etapa 4)
  assert.equal(offers.length, 0);
});

// --------------------------------------------------------------------------
// REGRA 3: rascunho órfão vinculado ao paciente já validado
// --------------------------------------------------------------------------

test("REGRA 3: rascunho orfao cujo telefone ja tem paciente validado e VINCULADO a ele e a guia vai para o prontuario desse paciente (sem processo paralelo)", async () => {
  programRegister({ patient_id: null }, { plans: [{ id: "pi-davi" }], extracted: { patient: { full_name: "Davi Átila Souza" } } });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p-davi" }, { patient_id: "p-davi" }, { patient_id: null }] });
  ctx.user.on("patients", "select", { data: [{ id: "p-davi", full_name: "Davi Átila Souza" }, { id: "p-irma", full_name: "Maria Souza" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-1" }] });
  await actions.registerAuthorizedGuide("d1", INPUT);

  const g = ctx.calls({ table: "guardians", op: "select" })[0];
  assert.deepEqual(filterOf(g, "ilike", "phone"), ["ilike", "phone", "%988887777"]);
  const pat = ctx.calls({ table: "patients", op: "select" })[0];
  assert.deepEqual(filterOf(pat, "in", "id"), ["in", "id", ["p-davi"]]);
  const link = draftUpdates()[0];
  assert.deepEqual(link.payload, { patient_id: "p-davi" });
  assert.deepEqual(filterOf(link, "is", "patient_id"), ["is", "patient_id", null]);
  const plans = ctx.calls({ table: "patient_insurance", op: "select" })[0];
  assert.deepEqual(filterOf(plans, "eq", "patient_id"), ["eq", "patient_id", "p-davi"]);
  assert.equal(ctx.calls({ table: "authorizations", op: "insert" }).length, 1);
  const promote = ctx.calls({ table: "patients", op: "update" })[0];
  assert.deepEqual(filterOf(promote, "eq", "id"), ["eq", "id", "p-davi"]);
});

test("REGRA 3: sem nome da crianca no rascunho vincula so se o telefone tiver UM unico paciente", async () => {
  programRegister({ patient_id: null }, { plans: [{ id: "pi-1" }] });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p-solo" }] });
  ctx.user.on("patients", "select", { data: [{ id: "p-solo", full_name: "Davi" }] });
  ctx.user.on("authorizations", "insert", { data: [{ id: "auth-1" }] });
  await actions.registerAuthorizedGuide("d1", INPUT);
  assert.deepEqual(draftUpdates()[0].payload, { patient_id: "p-solo" });
});

test("REGRA 3: irmaos no mesmo telefone sem nome que bata (ambiguo) NAO vincula: a guia fica guardada no contato", async () => {
  programRegister({ patient_id: null }, { extracted: { patient: { full_name: "Lucas Oliveira" } } });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p1" }, { patient_id: "p2" }] });
  ctx.user.on("patients", "select", { data: [{ id: "p1", full_name: "Davi Oliveira" }, { id: "p2", full_name: "Maria Oliveira" }] });
  const r = await actions.registerAuthorizedGuide("d1", INPUT);
  assert.deepEqual(r, { success: true, note: undefined });
  // unica escrita no rascunho e o registro da autorizacao, sem patient_id
  assert.equal(draftUpdates().length, 1);
  assert.equal("patient_id" in (draftUpdates()[0].payload as object), false);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

test("REGRA 3: telefone sem cadastro, telefone curto demais ou falha no update do vinculo = continua orfao", async () => {
  // sem responsaveis com esse telefone
  programRegister({ patient_id: null });
  ctx.user.on("guardians", "select", { data: [] });
  await actions.registerAuthorizedGuide("d1", INPUT);
  assert.equal(ctx.calls({ table: "patients", op: "select" }).length, 0);

  // telefone com menos de 8 digitos: nem consulta responsaveis
  ctx.reset();
  drafts({
    "id, patient_id, authorization_id": { id: "d1", patient_id: null, authorization_id: null, scheduling_enabled_at: null, guide_sent_at: null },
    "source_phone, extracted": { source_phone: "1234567", extracted: null },
  });
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
  await actions.registerAuthorizedGuide("d1", INPUT);
  assert.equal(ctx.calls({ table: "guardians" }).length, 0);

  // erro ao gravar o vinculo: segue sem paciente
  ctx.reset();
  programRegister({ patient_id: null });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p1" }] });
  ctx.user.on("patients", "select", { data: [{ id: "p1", full_name: "Davi" }] });
  ctx.user.responders.delete("registration_drafts:update");
  ctx.user.on("registration_drafts", "update", (call) => (call.payload && "patient_id" in (call.payload as object) ? { error: { message: "x" } } : { data: [{ id: "d1" }] }));
  const r = await actions.registerAuthorizedGuide("d1", INPUT);
  assert.equal(r.success, true);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

// --------------------------------------------------------------------------
// waiveDraftAuthorization (particular) e draftHasPlan
// --------------------------------------------------------------------------

const PLAN_ERR = {
  success: false,
  error: "Este contato tem plano de saúde — não pode ser tratado como particular. Registre a autorização do plano (“Plano autorizou”).",
};

function programWaive(draft: Record<string, unknown> | null) {
  drafts({ "patient_id, source_phone, extracted, bot_collected": draft, "patient_id": draft ? { patient_id: draft.patient_id ?? null } : null });
}

test("waive: sem sessao", async () => {
  unauth();
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), SESSION_ERR);
});

test("waive: contato com plano identificado pelo bot (is_private false ou carteirinha informada) nao pode ser particular", async () => {
  programWaive({ patient_id: null, source_phone: null, extracted: null, bot_collected: { is_private: false } });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  ctx.reset();
  programWaive({ patient_id: null, source_phone: null, extracted: null, bot_collected: { card_number: " 123 " } });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  assert.equal(ctx.calls({ op: "update" }).length, 0);
});

test("waive: bot is_private true e carteirinha vazia nao contam como plano", async () => {
  programWaive({ patient_id: null, source_phone: null, extracted: null, bot_collected: { is_private: true, card_number: "  " } });
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), { success: true });
});

test("waive: plano lido dos documentos (qualquer campo de insurance preenchido) bloqueia", async () => {
  for (const key of ["insurer_name", "insurer_id", "plan_name", "card_number"]) {
    ctx.reset();
    programWaive({ patient_id: null, source_phone: null, extracted: { insurance: { [key]: "X" } }, bot_collected: null });
    assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR, key);
  }
});

test("waive: arquivo detectado como carteirinha bloqueia", async () => {
  programWaive({ patient_id: null, source_phone: null, extracted: null, bot_collected: null });
  ctx.user.on("registration_draft_files", "select", { data: [{ id: "f1" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  const q = ctx.calls({ table: "registration_draft_files" })[0];
  assert.deepEqual(filterOf(q, "eq", "detected_type"), ["eq", "detected_type", "carteirinha"]);
});

test("waive: paciente ja vinculado com convenio nao particular (com operadora) bloqueia", async () => {
  programWaive({ patient_id: "p1", source_phone: null, extracted: null, bot_collected: null });
  ctx.user.on("patient_insurance", "select", { data: [{ id: "pi" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  const q = ctx.calls({ table: "patient_insurance" })[0];
  assert.deepEqual(filterOf(q, "in", "patient_id"), ["in", "patient_id", ["p1"]]);
  assert.deepEqual(filterOf(q, "eq", "is_private"), ["eq", "is_private", false]);
  assert.deepEqual(filterOf(q, "not", "insurer_id"), ["not", "insurer_id", "is", null]);
});

test("waive: contato sem paciente acha o plano pelos 8 ultimos digitos do telefone do responsavel (caso Theo/PROASA)", async () => {
  programWaive({ patient_id: null, source_phone: "+5591992635677", extracted: null, bot_collected: null });
  ctx.user.on("guardians", "select", {
    data: [
      { patient_id: "p-outro", phone: "(91) 98888-0000" },
      { patient_id: "p-theo", phone: "(91) 9263-5677" },
      { patient_id: null, phone: "(91) 9263-5677" },
    ],
  });
  ctx.user.on("patient_insurance", "select", { data: [{ id: "pi" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  const q = ctx.calls({ table: "patient_insurance" })[0];
  assert.deepEqual(filterOf(q, "in", "patient_id"), ["in", "patient_id", ["p-theo"]]);
});

test("waive: conversa do WhatsApp com operadora identificada bloqueia", async () => {
  programWaive({ patient_id: null, source_phone: PHONE, extracted: null, bot_collected: null });
  ctx.user.on("twilio_conversations", "select", { data: [{ id: "c1" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), PLAN_ERR);
  const q = ctx.calls({ table: "twilio_conversations" })[0];
  assert.deepEqual(filterOf(q, "eq", "phone_number"), ["eq", "phone_number", PHONE]);
});

test("waive: particular de verdade limpa a guia, marca dispensa so se nao ha guia no prontuario e promove o paciente", async () => {
  programWaive({ patient_id: "p1", source_phone: null, extracted: null, bot_collected: null });
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), { success: true });
  const upd = draftUpdates()[0];
  assert.deepEqual(upd.payload, { authorization_waived: true, plan_authorized_at: null, plan_authorized_by: null, authorized_guide: null });
  assert.deepEqual(filterOf(upd, "is", "authorization_id"), ["is", "authorization_id", null]);
  const promote = ctx.calls({ table: "patients", op: "update" })[0];
  assert.deepEqual(filterOf(promote, "eq", "id"), ["eq", "id", "p1"]);
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
});

test("waive: guia ja no prontuario (nenhuma linha atualizada) vira erro e nao promove", async () => {
  programWaive({ patient_id: "p1", source_phone: null, extracted: null, bot_collected: null });
  ctx.user.on("registration_drafts", "update", { data: [] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), { success: false, error: "Não foi possível dispensar a autorização — a guia já está no prontuário." });
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
  ctx.reset();
  programWaive({ patient_id: "p1", source_phone: null, extracted: null, bot_collected: null });
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.equal((await actions.waiveDraftAuthorization("d1")).success, false);
});

test("waive: contato inexistente e tratado como sem plano e segue para a dispensa", async () => {
  ctx.user.on("registration_drafts", "update", { data: [{ id: "d1" }] });
  assert.deepEqual(await actions.waiveDraftAuthorization("d1"), { success: true });
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
});

// --------------------------------------------------------------------------
// undoDraftAuthorization / disableDraftScheduling
// --------------------------------------------------------------------------

test("undoDraftAuthorization: bloqueios (habilitado, guia no prontuario) e sucesso mantem a etapa 2", async () => {
  unauth();
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), { success: false, error: "Contato não encontrado." });
  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", authorization_id: "a", scheduling_enabled_at: NOW } });
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), { success: false, error: "Retire a habilitação para agendamento antes de desfazer a autorização." });
  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", authorization_id: "a", scheduling_enabled_at: null } });
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), { success: false, error: "A guia já foi gravada no prontuário — ajuste ou cancele por lá." });
  assert.equal(ctx.calls({ op: "update" }).length, 0);

  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", authorization_id: null, scheduling_enabled_at: null } });
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), { success: true });
  assert.deepEqual(ctx.calls({ op: "update" })[0].payload, { plan_authorized_at: null, plan_authorized_by: null, authorization_waived: false, authorized_guide: null });

  ctx.reset();
  ctx.user.on("registration_drafts", "select", { data: { id: "d1", authorization_id: null, scheduling_enabled_at: null } });
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.undoDraftAuthorization("d1"), { success: false, error: "Não foi possível desfazer. Tente de novo." });
});

test("disableDraftScheduling: limpa a habilitacao; erro devolve mensagem", async () => {
  unauth();
  assert.deepEqual(await actions.disableDraftScheduling("d1"), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.disableDraftScheduling("d1"), { success: true });
  assert.deepEqual(ctx.calls({ op: "update" })[0].payload, { scheduling_enabled_at: null, scheduling_enabled_by: null });
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
  ctx.reset();
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.disableDraftScheduling("d1"), { success: false, error: "Não foi possível retirar a habilitação. Tente de novo." });
});

// --------------------------------------------------------------------------
// etapa 4: enableDraftScheduling (+ oferta automática, REGRA 3)
// --------------------------------------------------------------------------

function programEnable(draft: Record<string, unknown> | null, extra: Record<string, unknown> = {}) {
  drafts({
    "id, plan_authorized_at, authorization_waived, patient_id": draft,
    "source_phone, extracted": { source_phone: PHONE, extracted: null },
    "patient_id, source_phone, extracted, bot_collected": { patient_id: null, source_phone: null, extracted: null, bot_collected: null, ...extra },
  });
}
const AUTHORIZED = { id: "d1", plan_authorized_at: NOW, authorization_waived: false, patient_id: "p1" };

test("enable: sem sessao e contato inexistente", async () => {
  unauth();
  assert.deepEqual(await actions.enableDraftScheduling("d1"), SESSION_ERR);
  ctx.reset();
  assert.deepEqual(await actions.enableDraftScheduling("d1"), { success: false, error: "Contato não encontrado." });
});

test("enable: sem autorizacao nem dispensa pede para registrar antes de habilitar", async () => {
  programEnable({ id: "d1", plan_authorized_at: null, authorization_waived: false, patient_id: "p1" });
  assert.deepEqual(await actions.enableDraftScheduling("d1"), {
    success: false,
    error: "Registre a autorização do plano (ou dispense, se for particular) antes de habilitar.",
  });
  assert.equal(ctx.calls({ op: "update" }).length, 0);
  assert.equal(offers.length, 0);
});

test("enable: dispensa antiga de contato que ganhou plano nao vale como particular", async () => {
  programEnable({ id: "d1", plan_authorized_at: null, authorization_waived: true, patient_id: "p1" }, { extracted: { insurance: { insurer_name: "Unimed" } } });
  const r = await actions.enableDraftScheduling("d1");
  assert.deepEqual(r, {
    success: false,
    error: "Este contato tem plano de saúde — registre a autorização do plano (“Plano autorizou”) antes de habilitar.",
  });
  assert.equal(offers.length, 0);
});

test("enable: dispensa valida (particular) habilita e tambem dispara a oferta", async () => {
  programEnable({ id: "d1", plan_authorized_at: null, authorization_waived: true, patient_id: "p1" });
  const r = await actions.enableDraftScheduling("d1");
  assert.equal(r.success, true);
  assert.deepEqual(offers, [{ patientId: "p1", draftId: "d1" }]);
});

test("enable: grava habilitacao com autor/data e limpa a devolucao a recepcao", async () => {
  programEnable(AUTHORIZED);
  await actions.enableDraftScheduling("d1");
  const upd = draftUpdates()[0];
  assert.deepEqual(upd.payload, {
    scheduling_enabled_at: NOW,
    scheduling_enabled_by: "user-1",
    returned_to_reception_at: null,
    returned_to_reception_by: null,
    returned_to_reception_reason: null,
  });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "d1"]);
});

test("enable: erro ao gravar nao dispara oferta", async () => {
  programEnable(AUTHORIZED);
  ctx.user.on("registration_drafts", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.enableDraftScheduling("d1"), { success: false, error: "Não foi possível habilitar. Tente de novo." });
  assert.equal(offers.length, 0);
});

test("enable: oferta enviada devolve offer=sent e mensagem de WhatsApp enviado", async () => {
  programEnable(AUTHORIZED);
  const r = await actions.enableDraftScheduling("d1");
  assert.deepEqual(r, { success: true, offer: "sent", note: "Mensagem enviada ao responsável pelo WhatsApp com as opções de horário da 1ª avaliação." });
  assert.deepEqual(ctx.revalidated, PIPELINE_PATHS);
  // habilitacao gravada antes da oferta
  const order = ctx.log.map((e) => (e.kind === "db" ? `${(e as Call).table}:${(e as Call).op}` : e.kind));
  assert.ok(order.lastIndexOf("registration_drafts:update") < order.indexOf("offer"));
});

test("enable (REGRA 3): oferta ja em andamento ('duplicate') nao cria segunda; avisa que ja estava em andamento", async () => {
  programEnable(AUTHORIZED);
  fx.offer = async () => ({ status: "duplicate", offerId: "o-0" });
  const r = await actions.enableDraftScheduling("d1");
  assert.deepEqual(r, { success: true, offer: "duplicate", note: "A oferta de horários por WhatsApp já estava em andamento para este paciente." });
  assert.equal(offers.length, 1);
});

test("enable: oferta recusada ou com excecao vira offer=failed e a habilitacao NAO e desfeita", async () => {
  programEnable(AUTHORIZED);
  fx.offer = async () => ({ status: "no_slots", error: "Sem horários livres." });
  const r = await actions.enableDraftScheduling("d1");
  assert.deepEqual(r, {
    success: true,
    offer: "failed",
    note: "Não foi possível enviar a oferta de horários automaticamente (Sem horários livres.) Avise a família pelo botão de WhatsApp.",
  });

  ctx.reset();
  programEnable(AUTHORIZED);
  fx.offer = async () => {
    throw new Error("boom");
  };
  const errors = mock.method(console, "error", () => {});
  const r2 = await actions.enableDraftScheduling("d1");
  errors.mock.restore();
  assert.deepEqual(r2, {
    success: true,
    offer: "failed",
    note: "Não foi possível enviar a oferta de horários automaticamente. Avise a família pelo botão de WhatsApp.",
  });
  assert.equal(ctx.calls({ op: "delete" }).length, 0);
  assert.equal(draftUpdates().length, 1);
});

test("enable: contato sem paciente habilita mas nao oferece; nota pede conferir o cadastro", async () => {
  programEnable({ ...AUTHORIZED, patient_id: null });
  const r = await actions.enableDraftScheduling("d1");
  assert.deepEqual(r, { success: true, offer: undefined, note: "Habilitado. Falta conferir o cadastro para o paciente aparecer na agenda da Supervisão." });
  assert.equal(offers.length, 0);
});

test("enable (REGRA 3): rascunho orfao de telefone com paciente validado e vinculado antes de ofertar: a oferta vai para o paciente existente", async () => {
  programEnable({ ...AUTHORIZED, patient_id: null });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p-davi" }] });
  ctx.user.on("patients", "select", { data: [{ id: "p-davi", full_name: "Davi" }] });
  const r = await actions.enableDraftScheduling("d1");
  assert.equal(r.success && r.offer, "sent");
  assert.deepEqual(offers, [{ patientId: "p-davi", draftId: "d1" }]);
  const link = draftUpdates()[0];
  assert.deepEqual(link.payload, { patient_id: "p-davi" });
  assert.deepEqual(filterOf(link, "is", "patient_id"), ["is", "patient_id", null]);
});

test("enable (REGRA 3): orfao ambiguo (irmaos) segue sem paciente: habilita sem oferta e sem processo paralelo", async () => {
  programEnable({ ...AUTHORIZED, patient_id: null });
  ctx.user.on("guardians", "select", { data: [{ patient_id: "p1" }, { patient_id: "p2" }] });
  ctx.user.on("patients", "select", { data: [{ id: "p1", full_name: "A" }, { id: "p2", full_name: "B" }] });
  const r = await actions.enableDraftScheduling("d1");
  assert.equal(r.success && r.offer, undefined);
  assert.equal(offers.length, 0);
  assert.equal(draftUpdates().every((c) => !("patient_id" in (c.payload as object))), true);
});
