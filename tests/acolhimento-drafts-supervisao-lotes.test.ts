// Caracterização de app/supervisao/acolhimento/*-actions.ts, parte 1: portão de
// papel, remessas (PDF/JSON), edição inline, aprovação de contato, arquivos,
// links assinados e exclusão de lote. Trava o comportamento de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { installCommonMocks, filterOf } from "./helpers/acolhimento-drafts-fake-supabase.ts";
import { installSupervisaoMocks, kinds } from "./helpers/acolhimento-drafts-supervisao-mocks.ts";

const ctx = installCommonMocks();
const sup = installSupervisaoMocks(ctx);
const { fx, rec } = sup;

const actions = {
  ...(await import("../app/supervisao/acolhimento/batch-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/lead-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/lead-file-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/document-review-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/appointment-actions.ts")),
};
const { SIGNED_URL_TTL_SECONDS } = await import("@/lib/file-access");
const { DEV_CLINIC_ID } = await import("@/lib/constants");

const NOW = "2026-11-28T12:00:00.000Z";
const DENIED = "Você não tem permissão para esta ação.";

beforeEach(() => {
  ctx.reset();
  sup.reset();
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  ctx.asRole("supervisor");
});
after(() => {
  mock.timers.reset();
  mock.reset();
});

const pdfBytes = () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
function form(values: Record<string, unknown>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v as string | Blob);
  return f;
}
const pdfFile = (name = "remessa.pdf") => new File([pdfBytes()], name, { type: "application/pdf" });

// --------------------------------------------------------------------------
// portão de papel
// --------------------------------------------------------------------------

test("portao: toda action devolve erro de permissao para recepcao e nao toca no banco alem do perfil", async () => {
  ctx.reset();
  ctx.asRole("recepcao");
  const f = form({ file: pdfFile() });
  const results = [
    await actions.uploadIntakeBatch(f),
    await actions.uploadIntakeExtractedBatch(form({ file: new File(["[]"], "a.json") })),
    await actions.reprocessIntakeBatch("b"),
    await actions.updateIntakeLeadFields("l", { patient_cid: "F84" }),
    await actions.reviewIntakeLeadFile("f", { kind: "laudo" }),
    await actions.reprocessLaudoExtraction("f"),
    await actions.approveIntakeLeadDocuments("l", "t", "r"),
    await actions.rejectIntakeLeadDocuments("l", "ilegivel"),
    await actions.cancelIntakeLead("l"),
    await actions.resendIntakeSlots("l"),
    await actions.confirmIntakeLeadAppointment("l"),
    await actions.rejectIntakeLeadAppointment("l"),
    await actions.retryIntakeLead("l"),
    await actions.getIntakeFileUrl("f"),
    await actions.deleteIntakeBatch("b"),
    await actions.getIntakeBatchPdfUrl("b"),
  ];
  for (const r of results) assert.deepEqual(r, { success: false, error: DENIED });
  const bulk = await actions.approveIntakeLeadsAndStartContact(["l1", "l2"]);
  assert.deepEqual(bulk, {
    results: [
      { leadId: "l1", success: false, error: DENIED },
      { leadId: "l2", success: false, error: DENIED },
    ],
  });
  assert.equal(ctx.calls({}).filter((c) => c.table !== "profiles").length, 0);
  assert.equal(rec.laudos.length + rec.claims.length + rec.pushes.length, 0);
});

test("portao: supervisor, gestor passam; perfil inativo, sem perfil ou sem sessao nao", async () => {
  for (const [role, active, ok] of [
    ["supervisor", true, true],
    ["gestor", true, true],
    ["supervisor", false, false],
    ["terapeuta", true, false],
    [null, true, false],
  ] as const) {
    ctx.reset();
    ctx.asRole(role, active);
    const r = await actions.retryIntakeLead("l");
    assert.equal(r.success === false && r.error === DENIED, !ok, `${role}/${active}`);
  }
  ctx.reset();
  ctx.user.user = null;
  assert.deepEqual(await actions.retryIntakeLead("l"), { success: false, error: "Sessão expirada. Faça login de novo." });
});

// --------------------------------------------------------------------------
// uploadIntakeBatch
// --------------------------------------------------------------------------

test("uploadIntakeBatch: valida arquivo ausente, vazio, grande demais e nao-PDF pelos bytes", async () => {
  assert.deepEqual(await actions.uploadIntakeBatch(form({})), { success: false, error: "Selecione o PDF enviado pelo plano de saúde." });
  assert.deepEqual(await actions.uploadIntakeBatch(form({ file: new File([], "a.pdf") })), { success: false, error: "Selecione o PDF enviado pelo plano de saúde." });
  assert.deepEqual(await actions.uploadIntakeBatch(form({ file: new File([new Uint8Array(25 * 1024 * 1024 + 1)], "a.pdf") })), {
    success: false,
    error: "Arquivo maior que 25MB — não é possível enviar.",
  });
  // extensao .pdf mas conteudo de texto: o tipo real manda
  assert.deepEqual(await actions.uploadIntakeBatch(form({ file: new File(["nao sou pdf"], "a.pdf", { type: "application/pdf" }) })), {
    success: false,
    error: "Só arquivos PDF são aceitos nesta remessa.",
  });
  assert.equal(ctx.calls({ table: "insurance_intake_batches" }).length, 0);
});

test("uploadIntakeBatch: cria lote pending com caminho sanitizado, sobe o PDF, audita e agenda o processamento", async () => {
  const r = await actions.uploadIntakeBatch(form({ file: pdfFile("Remessa Unimed (1).pdf"), insurer_id: "ins-1" }));
  assert.equal(r.success, true);
  const batchId = (r as { batchId: string }).batchId;
  assert.match(batchId, /^[0-9a-f-]{36}$/);
  const ins = ctx.calls({ client: "user", table: "insurance_intake_batches", op: "insert" })[0];
  assert.deepEqual(ins.payload, {
    id: batchId,
    clinic_id: DEV_CLINIC_ID,
    insurer_id: "ins-1",
    storage_path: `intake/batches/${batchId}/Remessa_Unimed__1_.pdf`,
    original_name: "Remessa Unimed (1).pdf",
    mime_type: "application/pdf",
    size_bytes: pdfBytes().length,
    status: "pending",
    uploaded_by: "user-1",
  });
  const up = ctx.events("storage")[0] as unknown as { op: string; args: [string, unknown, { contentType: string; upsert: boolean }] };
  assert.equal(up.op, "upload");
  assert.equal(up.args[0], `intake/batches/${batchId}/Remessa_Unimed__1_.pdf`);
  assert.deepEqual(up.args[2], { contentType: "application/pdf", upsert: false });
  const audit = ctx.calls({ table: "audit_log", op: "insert" })[0];
  assert.deepEqual(audit.payload, {
    table_name: "insurance_intake_batches",
    row_id: batchId,
    action: "intake_batch_uploaded",
    actor_id: "user-1",
    clinic_id: DEV_CLINIC_ID,
    after: { insurer_id: "ins-1", original_name: "Remessa Unimed (1).pdf" },
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
  // o processamento so e agendado via after(); nada rodou ainda
  assert.equal(rec.claims.length, 0);
  assert.equal(ctx.afterCallbacks.length, 1);
  await ctx.afterCallbacks[0]();
  assert.deepEqual(rec.claims, [{ batchId }]);
  const order = kinds(ctx);
  assert.ok(order.indexOf("user:insurance_intake_batches:insert") < order.indexOf("storage"));
  assert.ok(order.indexOf("storage") < order.indexOf("admin:audit_log:insert"));
});

test("uploadIntakeBatch: insurer vazio ou 'auto' grava insurer_id null", async () => {
  for (const v of ["", "auto", "  auto".trim()]) {
    ctx.reset();
    ctx.asRole("supervisor");
    await actions.uploadIntakeBatch(form({ file: pdfFile(), insurer_id: v }));
    assert.equal((ctx.calls({ table: "insurance_intake_batches", op: "insert" })[0].payload as { insurer_id: unknown }).insurer_id, null);
  }
});

test("uploadIntakeBatch: sem permissao de gravar lote nao sobe arquivo", async () => {
  ctx.user.on("insurance_intake_batches", "insert", { error: { message: "rls" } });
  const r = await actions.uploadIntakeBatch(form({ file: pdfFile() }));
  assert.deepEqual(r, { success: false, error: "Você não tem permissão para enviar remessas de acolhimento." });
  assert.equal(ctx.events("storage").length, 0);
  assert.equal(ctx.afterCallbacks.length, 0);
});

test("uploadIntakeBatch: falha no upload marca o lote como failed e nao agenda processamento", async () => {
  ctx.admin.onStorage("upload", { error: { message: "x" } });
  const r = await actions.uploadIntakeBatch(form({ file: pdfFile() }));
  assert.deepEqual(r, { success: false, error: "Não foi possível enviar o arquivo. Tente de novo." });
  const upd = ctx.calls({ client: "admin", table: "insurance_intake_batches", op: "update" })[0];
  assert.deepEqual(upd.payload, { status: "failed", error: "Falha ao subir o arquivo." });
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
  assert.equal(ctx.afterCallbacks.length, 0);
  assert.equal(ctx.revalidated.length, 0);
});

test("uploadIntakeBatch: erro no processamento imediato e engolido (o cron cobre)", async () => {
  await actions.uploadIntakeBatch(form({ file: pdfFile() }));
  fx.claim = async () => {
    throw new Error("gemini caiu");
  };
  const errors = mock.method(console, "error", () => {});
  await ctx.afterCallbacks[0]();
  assert.equal(errors.mock.callCount(), 1);
  errors.mock.restore();
});

// --------------------------------------------------------------------------
// uploadIntakeExtractedBatch
// --------------------------------------------------------------------------

const jsonRecords = JSON.stringify([
  { client_name: "Davi Átila", birth_date: "2020-05-01", phone: "91988887777", guia: "G1", senha: "S1", card_code: "C1", therapies: ["Fono", "TO"], seq: "1", source_file: "a.pdf" },
]);

test("uploadIntakeExtractedBatch: valida arquivo, extensao .json, tamanho, JSON e registros reconhecidos", async () => {
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({})), { success: false, error: "Selecione o arquivo .json gerado pelo script de extração." });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File(["[]"], "a.txt") })), {
    success: false,
    error: "Esta remessa aceita apenas o .json gerado por scripts/extract_convenio_patients.py.",
  });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File([new Uint8Array(25 * 1024 * 1024 + 1)], "A.JSON") })), {
    success: false,
    error: "Arquivo maior que 25MB — não é possível enviar.",
  });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File(["{nope"], "a.json") })), { success: false, error: "O arquivo não é um JSON válido." });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File(["[{}]"], "a.json") })), {
    success: false,
    error: "Nenhum paciente reconhecido no JSON enviado — confira se é a saída do script.",
  });
  assert.equal(ctx.calls({ table: "insurance_intake_batches" }).length, 0);
});

test("uploadIntakeExtractedBatch: cria lote JSON, sobe o texto, audita com origem e ingere ja estruturado (sem IA)", async () => {
  ctx.user.on("insurers", "select", { data: { name: "Unimed" } });
  const r = await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "saida.json"), insurer_id: "ins-1" }));
  assert.equal(r.success, true);
  const batchId = (r as { batchId: string }).batchId;
  const ins = ctx.calls({ client: "user", table: "insurance_intake_batches", op: "insert" })[0];
  assert.equal((ins.payload as { mime_type: string }).mime_type, "application/json");
  assert.equal((ins.payload as { storage_path: string }).storage_path, `intake/batches/${batchId}/saida.json`);
  const up = ctx.events("storage")[0] as unknown as { args: [string, string, { contentType: string }] };
  assert.equal(up.args[1], jsonRecords);
  assert.equal(up.args[2].contentType, "application/json");
  assert.deepEqual((ctx.calls({ table: "audit_log", op: "insert" })[0].payload as { after: unknown }).after, {
    insurer_id: "ins-1",
    original_name: "saida.json",
    source: "python_table_extraction",
  });
  const [batchArg, extraction, source] = rec.ingests[0] as [unknown, { detected_insurer_name: string; rows: Array<{ patient_full_name: string; plan_name: string }> }, string];
  assert.deepEqual(batchArg, { id: batchId, clinic_id: DEV_CLINIC_ID, insurer_id: "ins-1" });
  assert.equal(source, "python-table");
  assert.equal(extraction.detected_insurer_name, "Unimed");
  assert.equal(extraction.rows[0].patient_full_name, "Davi Átila");
  assert.equal(extraction.rows[0].plan_name, "Unimed");
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
  // diferente do PDF, nada e agendado via after()
  assert.equal(ctx.afterCallbacks.length, 0);
});

test("uploadIntakeExtractedBatch: sem convenio escolhido nao consulta insurers e o nome vem nulo", async () => {
  await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "saida.json"), insurer_id: "auto" }));
  assert.equal(ctx.calls({ table: "insurers" }).length, 0);
  assert.equal((rec.ingests[0][1] as { detected_insurer_name: unknown }).detected_insurer_name, null);
});

test("uploadIntakeExtractedBatch: sem permissao de gravar lote ou falha no upload", async () => {
  ctx.user.on("insurance_intake_batches", "insert", { error: { message: "rls" } });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "a.json") })), {
    success: false,
    error: "Você não tem permissão para enviar remessas de acolhimento.",
  });
  ctx.reset();
  ctx.asRole("supervisor");
  ctx.admin.onStorage("upload", { error: { message: "x" } });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "a.json") })), {
    success: false,
    error: "Não foi possível enviar o arquivo. Tente de novo.",
  });
  assert.deepEqual(ctx.calls({ client: "admin", table: "insurance_intake_batches", op: "update" })[0].payload, { status: "failed", error: "Falha ao subir o arquivo." });
  assert.equal(rec.ingests.length, 0);
});

test("uploadIntakeExtractedBatch: PINADO: ingestao 'failed' devolve o erro (ou padrao) mas o lote e o arquivo continuam gravados e nada e revalidado", async () => {
  fx.ingest = async () => ({ status: "failed", error: "linhas invalidas" });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "a.json") })), { success: false, error: "linhas invalidas" });
  assert.equal(ctx.revalidated.length, 0);
  assert.equal(ctx.calls({ table: "insurance_intake_batches", op: "delete" }).length, 0);
  fx.ingest = async () => ({ status: "failed" });
  assert.deepEqual(await actions.uploadIntakeExtractedBatch(form({ file: new File([jsonRecords], "a.json") })), {
    success: false,
    error: "Falha ao processar o arquivo importado.",
  });
});

// --------------------------------------------------------------------------
// reprocessIntakeBatch
// --------------------------------------------------------------------------

test("reprocessIntakeBatch: lote inexistente, falha com/sem mensagem e sucesso", async () => {
  assert.deepEqual(await actions.reprocessIntakeBatch("b1"), { success: false, error: "Lote não encontrado." });
  assert.equal(rec.claims.length, 0);
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1" } });
  fx.claim = async () => [{ status: "failed", error: "PDF ilegível" }];
  assert.deepEqual(await actions.reprocessIntakeBatch("b1"), { success: false, error: "PDF ilegível" });
  fx.claim = async () => [];
  assert.deepEqual(await actions.reprocessIntakeBatch("b1"), { success: false, error: "Não foi possível reprocessar agora." });
  assert.equal(ctx.revalidated.length, 0);
  fx.claim = async () => [{ status: "done" }];
  assert.deepEqual(await actions.reprocessIntakeBatch("b1"), { success: true });
  assert.deepEqual(rec.claims.at(-1), { batchId: "b1" });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

// --------------------------------------------------------------------------
// updateIntakeLeadFields
// --------------------------------------------------------------------------

test("updateIntakeLeadFields: lead inexistente e status que ja avancou", async () => {
  assert.deepEqual(await actions.updateIntakeLeadFields("l1", { patient_cid: "F84" }), { success: false, error: "Acolhimento não encontrado." });
  for (const status of ["pending_supervisor", "awaiting_slot", "pending_confirmation", "scheduled", "cancelled"]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: { status } });
    assert.deepEqual(await actions.updateIntakeLeadFields("l1", { patient_cid: "F84" }), {
      success: false,
      error: "Este acolhimento já avançou no fluxo e não pode mais ser editado aqui.",
    });
    assert.equal(ctx.calls({ table: "insurance_intake_leads", op: "update" }).length, 0);
  }
});

test("updateIntakeLeadFields: normaliza CPF, datas, telefone e sessoes; ignora campos fora da lista; carimba updated_at", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "extracted" } });
  const r = await actions.updateIntakeLeadFields("l1", {
    patient_full_name: "  Davi  ",
    patient_cpf: "123.456.789-09",
    guardian_cpf: "000.000.000-00",
    patient_birth_date: "01/05/2020",
    card_valid_until: "31/02/2027",
    valid_from: "",
    valid_to: "2026-12-31",
    phone_e164: "(91) 98888-7777",
    sessions_authorized: "12",
    patient_cid: "   ",
    status: "scheduled",
    patient_id: "hack",
  });
  assert.deepEqual(r, { success: true });
  const upd = ctx.calls({ table: "insurance_intake_leads", op: "update" })[0];
  assert.deepEqual(upd.payload, {
    patient_full_name: "Davi",
    patient_cpf: "12345678909",
    guardian_cpf: null,
    patient_birth_date: "2020-05-01",
    // PINADO: data impossivel (31/02) nao e rejeitada: o texto cru e gravado
    card_valid_until: "31/02/2027",
    valid_from: null,
    valid_to: "2026-12-31",
    phone_e164: "+5591988887777",
    sessions_authorized: 12,
    patient_cid: null,
    updated_at: NOW,
  });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "l1"]);
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("updateIntakeLeadFields: sessoes nao numericas ou zero viram null; editavel em failed e awaiting_documents", async () => {
  for (const status of ["failed", "awaiting_documents"]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: { status } });
    await actions.updateIntakeLeadFields("l1", { sessions_authorized: "abc" });
    assert.equal((ctx.calls({ op: "update" })[0].payload as { sessions_authorized: unknown }).sessions_authorized, null);
  }
  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "extracted" } });
  await actions.updateIntakeLeadFields("l1", { sessions_authorized: "0" });
  assert.equal((ctx.calls({ table: "insurance_intake_leads", op: "update" })[0].payload as { sessions_authorized: unknown }).sessions_authorized, null);
});

test("updateIntakeLeadFields: patch so com campos nao permitidos nao grava nada e retorna sucesso", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "extracted" } });
  assert.deepEqual(await actions.updateIntakeLeadFields("l1", { status: "scheduled" }), { success: true });
  assert.equal(ctx.calls({ op: "update" }).length, 0);
  assert.equal(ctx.revalidated.length, 0);
});

test("updateIntakeLeadFields: erro ao salvar", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "extracted" } });
  ctx.user.on("insurance_intake_leads", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.updateIntakeLeadFields("l1", { patient_cid: "F84" }), { success: false, error: "Não foi possível salvar as alterações." });
  assert.equal(ctx.revalidated.length, 0);
});

// --------------------------------------------------------------------------
// approveIntakeLeadsAndStartContact
// --------------------------------------------------------------------------

function lead(extra: Record<string, unknown> = {}) {
  return {
    id: "l1",
    clinic_id: "clinic-1",
    status: "extracted",
    patient_full_name: "Davi Átila",
    patient_birth_date: "2020-05-01",
    patient_cpf: "12345678909",
    patient_sexo: "M",
    patient_cid: "F84",
    phone_e164: "+5591988887777",
    guardian_full_name: "Maria",
    guardian_cpf: "11122233396",
    guardian_email: "m@x.com",
    guardian_relationship: "mãe",
    duplicate_patient_id: null,
    ...extra,
  };
}

test("aprovar contato: lead inexistente, status ja processado e dados obrigatorios faltando", async () => {
  assert.deepEqual(await actions.approveIntakeLeadsAndStartContact(["l1"]), { results: [{ leadId: "l1", success: false, error: "Acolhimento não encontrado." }] });
  for (const status of ["awaiting_documents", "pending_supervisor", "awaiting_slot", "scheduled", "cancelled"]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: lead({ status }) });
    assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], { leadId: "l1", success: false, error: "Este acolhimento já foi processado." });
  }
  for (const missing of ["patient_full_name", "patient_birth_date", "phone_e164"]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: lead({ [missing]: null }) });
    assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], {
      leadId: "l1",
      success: false,
      error: "Preencha nome, data de nascimento e telefone antes de aprovar.",
    });
  }
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
});

test("aprovar contato: 'failed' tambem pode ser aprovado", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ status: "failed" }) });
  ctx.user.on("patients", "insert", { data: { id: "p-new" } });
  ctx.user.on("guardians", "insert", { data: { id: "g-new" } });
  assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], { leadId: "l1", success: true });
});

test("aprovar contato (REGRA 3): outro acolhimento em andamento no mesmo telefone bloqueia e nao cria paciente nem manda WhatsApp", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.admin.on("insurance_intake_leads", "select", { count: 1 });
  const r = await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.deepEqual(r.results[0], { leadId: "l1", success: false, error: "Já existe outro acolhimento em andamento para este telefone." });
  const q = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "select" })[0];
  assert.deepEqual(filterOf(q, "eq", "phone_e164"), ["eq", "phone_e164", "+5591988887777"]);
  assert.deepEqual(filterOf(q, "neq", "id"), ["neq", "id", "l1"]);
  assert.deepEqual(filterOf(q, "in", "status"), ["in", "status", ["awaiting_documents", "pending_supervisor", "awaiting_slot", "pending_confirmation"]]);
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
  assert.equal(ctx.events("start").length, 0);
});

test("aprovar contato: cria paciente interessado e responsavel, vincula ao lead, inicia o bot e marca awaiting_documents com auditoria", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.user.on("patients", "insert", { data: { id: "p-new" } });
  ctx.user.on("guardians", "insert", { data: { id: "g-new" } });
  const r = await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.deepEqual(r.results, [{ leadId: "l1", success: true }]);
  const p = ctx.calls({ client: "user", table: "patients", op: "insert" })[0];
  assert.deepEqual(p.payload, {
    clinic_id: DEV_CLINIC_ID,
    full_name: "Davi Átila",
    birth_date: "2020-05-01",
    cpf: "12345678909",
    sexo: "M",
    cid: "F84",
    status: "interessado",
    entry_source: "acolhimento_plano_saude",
    first_contact_at: NOW,
    created_by: "user-1",
  });
  const g = ctx.calls({ table: "guardians", op: "insert" })[0];
  assert.deepEqual(g.payload, {
    patient_id: "p-new",
    full_name: "Maria",
    phone: "+5591988887777",
    cpf: "11122233396",
    email: "m@x.com",
    relationship: "mãe",
    is_financial: true,
  });
  const leadUpdates = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" });
  assert.deepEqual(leadUpdates[0].payload, { patient_id: "p-new" });
  assert.deepEqual(leadUpdates[1].payload, { patient_id: "p-new", guardian_id: "g-new" });
  assert.deepEqual(leadUpdates[2].payload, { status: "awaiting_documents", approved_at: NOW, approved_by: "user-1", contact_sent_at: NOW });
  const audit = ctx.calls({ table: "audit_log", op: "insert" })[0].payload as Array<{ action: string; clinic_id: string }>;
  assert.deepEqual(audit.map((a) => a.action), ["intake_lead_approved", "intake_contact_sent"]);
  assert.equal(audit[0].clinic_id, "clinic-1");
  // a mensagem do bot sai DEPOIS de vincular paciente/responsavel e ANTES de marcar awaiting_documents
  const order = kinds(ctx);
  assert.ok(order.lastIndexOf("admin:insurance_intake_leads:update") > order.indexOf("start"));
  assert.ok(order.indexOf("start") > order.indexOf("user:guardians:insert"));
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("aprovar contato: responsavel sem nome vira 'Responsável'", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ guardian_full_name: null }) });
  ctx.user.on("patients", "insert", { data: { id: "p" } });
  ctx.user.on("guardians", "insert", { data: { id: "g" } });
  await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.equal((ctx.calls({ table: "guardians", op: "insert" })[0].payload as { full_name: string }).full_name, "Responsável");
});

test("aprovar contato: erro ao criar paciente (CPF repetido) nao segue", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.user.on("patients", "insert", { error: { message: "dup" } });
  assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], {
    leadId: "l1",
    success: false,
    error: "Não foi possível criar o paciente (CPF já cadastrado?).",
  });
  assert.equal(ctx.calls({ table: "guardians" }).length, 0);
  assert.equal(ctx.events("start").length, 0);
});

test("aprovar contato: paciente duplicado ja detectado e reaproveitado e so completa campos vazios (nunca sobrescreve)", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ duplicate_patient_id: "p-old" }) });
  ctx.user.on("patients", "select", { data: { cpf: "99999999999", sexo: null, cid: null } });
  ctx.user.on("guardians", "select", { data: { id: "g-old", cpf: null, email: "velho@x.com", relationship: null } });
  const r = await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.equal(r.results[0].success, true);
  assert.equal(ctx.calls({ table: "patients", op: "insert" }).length, 0);
  const upd = ctx.calls({ client: "user", table: "patients", op: "update" })[0];
  assert.deepEqual(upd.payload, { sexo: "M", cid: "F84" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "p-old"]);
  const gu = ctx.calls({ table: "guardians", op: "update" })[0];
  assert.deepEqual(gu.payload, { cpf: "11122233396", relationship: "mãe" });
  assert.deepEqual(filterOf(gu, "eq", "id"), ["eq", "id", "g-old"]);
  assert.equal(ctx.calls({ table: "guardians", op: "insert" }).length, 0);
  // o vinculo ao lead usa o responsavel existente
  const links = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" });
  assert.deepEqual(links[0].payload, { patient_id: "p-old", guardian_id: "g-old" });
});

test("aprovar contato: duplicata sem nada a completar nao faz update", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ duplicate_patient_id: "p-old" }) });
  ctx.user.on("patients", "select", { data: { cpf: "1", sexo: "F", cid: "X" } });
  ctx.user.on("guardians", "select", { data: { id: "g-old", cpf: "1", email: "e", relationship: "pai" } });
  await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.equal(ctx.calls({ table: "patients", op: "update" }).length, 0);
  assert.equal(ctx.calls({ table: "guardians", op: "update" }).length, 0);
});

test("aprovar contato: erro ao salvar responsavel avisa que o paciente foi criado e para antes do WhatsApp", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.user.on("patients", "insert", { data: { id: "p-new" } });
  ctx.user.on("guardians", "insert", { error: { message: "x" } });
  assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], {
    leadId: "l1",
    success: false,
    error: "Paciente criado, mas houve erro ao salvar o responsável.",
  });
  assert.equal(ctx.events("start").length, 0);
});

test("aprovar contato: falha do bot marca o lead 'failed' com o motivo e nao aprova", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.user.on("patients", "insert", { data: { id: "p" } });
  ctx.user.on("guardians", "insert", { data: { id: "g" } });
  fx.start = async () => ({ success: false, error: "Número sem WhatsApp." });
  assert.deepEqual((await actions.approveIntakeLeadsAndStartContact(["l1"])).results[0], { leadId: "l1", success: false, error: "Número sem WhatsApp." });
  const last = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" }).at(-1)!;
  assert.deepEqual(last.payload, { status: "failed", status_reason: "Número sem WhatsApp." });
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  ctx.user.on("patients", "insert", { data: { id: "p" } });
  ctx.user.on("guardians", "insert", { data: { id: "g" } });
  fx.start = async () => ({ success: false });
  const r = await actions.approveIntakeLeadsAndStartContact(["l1"]);
  assert.equal(r.results[0].success === false && r.results[0].error, "Falha ao enviar mensagem via WhatsApp.");
  assert.deepEqual(ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" }).at(-1)!.payload, { status: "failed", status_reason: "Falha ao enviar WhatsApp." });
});

test("aprovar contato: cada lead e independente (falha em um nao impede os demais) e a ordem do resultado e a da entrada", async () => {
  ctx.user.on("insurance_intake_leads", "select", (call) => {
    const id = (call.filters.find((f) => f[1] === "id") ?? [])[2];
    return { data: id === "bad" ? lead({ id: "bad", patient_full_name: null }) : lead({ id: String(id) }) };
  });
  ctx.user.on("patients", "insert", { data: { id: "p" } });
  ctx.user.on("guardians", "insert", { data: { id: "g" } });
  const r = await actions.approveIntakeLeadsAndStartContact(["a", "bad", "c"]);
  assert.deepEqual(r.results.map((x) => [x.leadId, x.success]), [["a", true], ["bad", false], ["c", true]]);
  assert.equal(ctx.events("start").length, 2);
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

// --------------------------------------------------------------------------
// arquivos, laudo, retry
// --------------------------------------------------------------------------

test("reviewIntakeLeadFile: grava tipo e decisao com autor/data; sem nada para gravar nao chama o banco", async () => {
  assert.deepEqual(await actions.reviewIntakeLeadFile("f1", {}), { success: true });
  assert.equal(ctx.calls({ op: "update" }).length, 0);
  assert.deepEqual(await actions.reviewIntakeLeadFile("f1", { kind: "guia", decision: "approved" }), { success: true });
  const upd = ctx.calls({ table: "insurance_intake_lead_files", op: "update" })[0];
  assert.deepEqual(upd.payload, { kind: "guia", review_status: "approved", reviewed_at: NOW, reviewed_by: "user-1" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "f1"]);
  await actions.reviewIntakeLeadFile("f1", { kind: "outro" });
  assert.deepEqual(ctx.calls({ op: "update" }).at(-1)!.payload, { kind: "outro" });
  assert.deepEqual(ctx.revalidated, ["/supervisao", "/supervisao"]);
});

test("reviewIntakeLeadFile: erro ao salvar", async () => {
  ctx.user.on("insurance_intake_lead_files", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.reviewIntakeLeadFile("f1", { decision: "rejected" }), { success: false, error: "Não foi possível salvar a classificação do arquivo." });
});

test("reprocessLaudoExtraction: roda a leitura do arquivo e revalida; PINADO: nao confere se o arquivo existe nem o resultado da leitura", async () => {
  fx.laudo = async () => {
    throw new Error("nao deveria importar");
  };
  await assert.rejects(() => actions.reprocessLaudoExtraction("f1"), /nao deveria importar/);
  fx.laudo = async () => undefined;
  assert.deepEqual(await actions.reprocessLaudoExtraction("f2"), { success: true });
  assert.deepEqual(rec.laudos, ["f1", "f2"]);
  assert.equal(ctx.calls({ table: "insurance_intake_lead_files" }).length, 0);
});

test("retryIntakeLead: so lead 'failed' volta para 'extracted' limpando o motivo", async () => {
  assert.deepEqual(await actions.retryIntakeLead("l1"), { success: false, error: "Acolhimento não encontrado." });
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "scheduled" } });
  assert.deepEqual(await actions.retryIntakeLead("l1"), { success: false, error: "Só é possível tentar de novo um acolhimento que falhou." });
  assert.equal(ctx.calls({ op: "update" }).length, 0);

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "failed" } });
  assert.deepEqual(await actions.retryIntakeLead("l1"), { success: true });
  assert.deepEqual(ctx.calls({ op: "update" })[0].payload, { status: "extracted", status_reason: null });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "failed" } });
  ctx.user.on("insurance_intake_leads", "update", { error: { message: "x" } });
  assert.deepEqual(await actions.retryIntakeLead("l1"), { success: false, error: "Não foi possível reiniciar este acolhimento." });
});

// --------------------------------------------------------------------------
// links assinados
// --------------------------------------------------------------------------

test("getIntakeFileUrl: arquivo inexistente, erro ao assinar (sem auditar) e sucesso auditado com clinica", async () => {
  assert.deepEqual(await actions.getIntakeFileUrl("f1"), { success: false, error: "Arquivo não encontrado." });

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_lead_files", "select", { data: { id: "f1", storage_path: "intake/x.pdf", lead_id: "l", insurance_intake_leads: { clinic_id: "c1" } } });
  ctx.admin.onStorage("createSignedUrl", { error: { message: "x" } });
  assert.deepEqual(await actions.getIntakeFileUrl("f1"), { success: false, error: "Não foi possível gerar o link do arquivo." });
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_lead_files", "select", { data: { id: "f1", storage_path: "intake/x.pdf", lead_id: "l", insurance_intake_leads: [{ clinic_id: "c1" }] } });
  assert.deepEqual(await actions.getIntakeFileUrl("f1"), { success: true, url: `https://signed.example/intake/x.pdf?ttl=${SIGNED_URL_TTL_SECONDS}` });
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_lead_files",
    row_id: "f1",
    action: "download",
    actor_id: "user-1",
    clinic_id: "c1",
  });
});

test("getIntakeFileUrl: sem relacao de lead audita clinic_id null", async () => {
  ctx.user.on("insurance_intake_lead_files", "select", { data: { id: "f1", storage_path: "p", lead_id: "l", insurance_intake_leads: null } });
  await actions.getIntakeFileUrl("f1");
  assert.equal((ctx.calls({ table: "audit_log", op: "insert" })[0].payload as { clinic_id: unknown }).clinic_id, null);
});

test("getIntakeBatchPdfUrl: lote inexistente, erro ao assinar e sucesso auditado", async () => {
  assert.deepEqual(await actions.getIntakeBatchPdfUrl("b1"), { success: false, error: "Lote não encontrado." });
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1", storage_path: "intake/batches/b1/a.pdf", clinic_id: "c1" } });
  ctx.admin.onStorage("createSignedUrl", { error: { message: "x" } });
  assert.deepEqual(await actions.getIntakeBatchPdfUrl("b1"), { success: false, error: "Não foi possível gerar o link do arquivo." });
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);

  ctx.admin.onStorage("createSignedUrl", { data: { signedUrl: "https://s/x" } });
  assert.deepEqual(await actions.getIntakeBatchPdfUrl("b1"), { success: true, url: "https://s/x" });
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_batches",
    row_id: "b1",
    action: "download",
    actor_id: "user-1",
    clinic_id: "c1",
  });
});

// --------------------------------------------------------------------------
// deleteIntakeBatch
// --------------------------------------------------------------------------

test("deleteIntakeBatch: lote inexistente e lote com acolhimento ja agendado e bloqueado sem apagar nada", async () => {
  assert.deepEqual(await actions.deleteIntakeBatch("b1"), { success: false, error: "Lote não encontrado." });
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1", storage_path: "p", clinic_id: "c" } });
  ctx.user.on("insurance_intake_leads", "select", { data: [{ id: "l1", status: "awaiting_slot", patient_id: "p1" }, { id: "l2", status: "scheduled", patient_id: "p2" }] });
  assert.deepEqual(await actions.deleteIntakeBatch("b1"), {
    success: false,
    error: "Este lote tem acolhimento(s) já agendado(s) — cancele-os individualmente antes de excluir o lote.",
  });
  assert.equal(ctx.calls({ client: "admin" }).length, 0);
  assert.equal(ctx.events("storage").length, 0);
});

test("deleteIntakeBatch: arquiva paciente criado pelo acolhimento sem agendamento, apaga arquivos nao promovidos e o PDF, exclui o lote e audita", async () => {
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1", storage_path: "intake/batches/b1/a.pdf", clinic_id: "c1" } });
  ctx.user.on("insurance_intake_leads", "select", {
    data: [{ id: "l1", status: "extracted", patient_id: "p1" }, { id: "l2", status: "cancelled", patient_id: "p2" }, { id: "l3", status: "extracted", patient_id: null }],
  });
  ctx.admin.on("appointments", "select", (call) => ({ count: filterOf(call, "eq", "patient_id")![2] === "p2" ? 3 : 0 }));
  ctx.admin.on("insurance_intake_lead_files", "select", { data: [{ storage_path: "intake/l1/a.jpg", document_id: null }, { storage_path: "p/doc/b.pdf", document_id: "doc" }] });
  const r = await actions.deleteIntakeBatch("b1");
  assert.deepEqual(r, { success: true });
  const archived = ctx.calls({ client: "admin", table: "patients", op: "update" });
  assert.equal(archived.length, 1);
  assert.deepEqual(archived[0].payload, { status: "arquivado" });
  assert.deepEqual(filterOf(archived[0], "eq", "id"), ["eq", "id", "p1"]);
  assert.deepEqual(filterOf(archived[0], "eq", "entry_source"), ["eq", "entry_source", "acolhimento_plano_saude"]);
  const files = ctx.calls({ table: "insurance_intake_lead_files" })[0];
  assert.deepEqual(filterOf(files, "in", "lead_id"), ["in", "lead_id", ["l1", "l2", "l3"]]);
  const storage = ctx.events("storage") as unknown as Array<{ args: unknown[] }>;
  assert.deepEqual(storage.map((s) => s.args[0]), [["intake/l1/a.jpg"], ["intake/batches/b1/a.pdf"]]);
  const del = ctx.calls({ table: "insurance_intake_batches", op: "delete" })[0];
  assert.deepEqual(filterOf(del, "eq", "id"), ["eq", "id", "b1"]);
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_batches",
    row_id: "b1",
    action: "intake_batch_deleted",
    actor_id: "user-1",
    clinic_id: "c1",
    after: { leads_count: 3 },
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("deleteIntakeBatch: lote sem leads nem arquivo so remove o PDF do lote; erro ao excluir nao audita", async () => {
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1", storage_path: "intake/batches/b1/a.pdf", clinic_id: "c1" } });
  ctx.admin.on("insurance_intake_batches", "delete", { error: { message: "x" } });
  assert.deepEqual(await actions.deleteIntakeBatch("b1"), { success: false, error: "Não foi possível excluir o lote." });
  assert.equal(ctx.calls({ table: "insurance_intake_lead_files" }).length, 0);
  assert.equal(ctx.events("storage").length, 1);
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
  assert.equal(ctx.revalidated.length, 0);
});

test("deleteIntakeBatch: lote sem storage_path nao tenta remover PDF", async () => {
  ctx.user.on("insurance_intake_batches", "select", { data: { id: "b1", storage_path: null, clinic_id: "c1" } });
  assert.deepEqual(await actions.deleteIntakeBatch("b1"), { success: true });
  assert.equal(ctx.events("storage").length, 0);
});
