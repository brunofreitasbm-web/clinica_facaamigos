// Caracterização de app/recepcao/non-patient-actions.ts (botão "Não é paciente") e
// createInteressadoAction/listIntakeOptions de app/recepcao/actions.ts.
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, installCommonMocks, filterOf } from "./helpers/recepcao-actions-fake.ts";

const NOW_ISO = "2026-11-28T15:00:00.000Z";
const CLINIC = "c0000000-0000-0000-0000-000000000001";
const INSURER = "11111111-2222-3333-4444-555555555555";

const merge = { calls: [] as string[], survivor: null as string | null, throws: null as unknown };
const particular = { calls: [] as unknown[][], result: { success: true } as { success: boolean; error?: string } };

let N: typeof import("@/app/recepcao/non-patient-actions");
let R: typeof import("@/app/recepcao/actions");
let consoleError: ReturnType<typeof mock.method>;

before(async () => {
  installCommonMocks();
  mock.module("@/lib/patient-merge", {
    namedExports: {
      mergeDuplicatesOf: async (id: string) => {
        merge.calls.push(id);
        if (merge.throws) throw merge.throws;
        return merge.survivor ?? id;
      },
    },
  });
  mock.module("@/app/actions/patient-particular", {
    namedExports: {
      setPatientParticular: async (...a: unknown[]) => {
        particular.calls.push(a);
        return particular.result;
      },
    },
  });
  N = await import("@/app/recepcao/non-patient-actions");
  R = await import("@/app/recepcao/actions");
});

beforeEach(() => {
  resetEnv();
  merge.calls = [];
  merge.survivor = null;
  merge.throws = null;
  particular.calls = [];
  particular.result = { success: true };
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW_ISO) });
  consoleError = mock.method(console, "error", () => {});
});
afterEach(() => {
  mock.timers.reset();
  consoleError.mock.restore();
});
after(() => mock.reset());

function asStaff(role = "recepcao", active = true) {
  env.server.on("profiles", "select", { data: { role, active } });
}

const draft = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  status: "pending",
  patient_id: null,
  extracted: null,
  guide_sent_at: null,
  plan_authorized_at: null,
  scheduling_enabled_at: null,
  authorization_id: null,
  ...over,
});

const mark = (over: Record<string, unknown> = {}) => ({ phone: "+5511999990000", reasonValue: "duvida", ...over });

// ───────────────────────── markContactNotPatient ─────────────────────────

test("portão de papel: sem login, família e terapeuta são barrados; recepção, supervisão e gestão passam", async () => {
  resetEnv({ user: null });
  assert.deepEqual(await N.markContactNotPatient(mark()), { success: false, error: "Sessão expirada. Faça login de novo." });
  for (const role of ["responsavel", "terapeuta"]) {
    resetEnv();
    asStaff(role);
    assert.deepEqual(await N.markContactNotPatient(mark()), { success: false, error: "Você não tem permissão para esta ação." }, role);
  }
  resetEnv();
  asStaff("recepcao", false);
  assert.equal((await N.markContactNotPatient(mark())).success, false);
  for (const role of ["recepcao", "supervisor", "gestor"]) {
    resetEnv();
    asStaff(role);
    env.admin.on("non_patient_contacts", "upsert", { data: { id: "m1" } });
    assert.equal((await N.markContactNotPatient(mark())).success, true, role);
  }
  // nada de admin quando barrado
  resetEnv({ user: null });
  await N.unmarkContactNotPatient("+5511999990000");
  assert.equal(env.admin.log.length, 0);
});

test("motivo inválido ou 'Outro' sem detalhe: erro antes de tocar no banco admin", async () => {
  asStaff();
  const expected = { success: false, error: 'Escolha o motivo (em "Outro", descreva em poucas palavras).' };
  assert.deepEqual(await N.markContactNotPatient(mark({ reasonValue: "xyz" })), expected);
  assert.deepEqual(await N.markContactNotPatient(mark({ reasonValue: "outro", detail: "  " })), expected);
  assert.equal(env.admin.log.length, 0);
});

test("sem telefone: tenta o do rascunho; sem nenhum, recusa", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", (c) => (c.columns === "source_phone" ? { data: { source_phone: null } } : { data: [] }));
  assert.deepEqual(await N.markContactNotPatient({ draftId: "d1", reasonValue: "duvida" }), { success: false, error: "Contato sem telefone: não dá para marcar." });
  assert.deepEqual(await N.markContactNotPatient({ reasonValue: "duvida", phone: "   " }), { success: false, error: "Contato sem telefone: não dá para marcar." });

  resetEnv();
  asStaff();
  env.admin.on("registration_drafts", "select", (c) => (c.columns === "source_phone" ? { data: { source_phone: "+5511888880000" } } : { data: [] }));
  env.admin.on("non_patient_contacts", "upsert", { data: { id: "m1" } });
  const r = await N.markContactNotPatient({ draftId: "d1", reasonValue: "duvida" });
  assert.equal(r.success, true);
  assert.equal((env.admin.calls("non_patient_contacts", "upsert")[0].payload as { phone: string }).phone, "+5511888880000");
});

test("contato com guia/autorização/agendamento em andamento NÃO pode ser marcado (qualquer um dos 4 sinais)", async () => {
  for (const sig of ["guide_sent_at", "plan_authorized_at", "scheduling_enabled_at", "authorization_id"]) {
    resetEnv();
    asStaff();
    env.admin.on("registration_drafts", "select", { data: [draft({ [sig]: "2026-11-01T00:00:00Z" })] });
    const r = await N.markContactNotPatient(mark());
    assert.deepEqual(r, { success: false, error: 'Este contato já tem guia ou agendamento em andamento. Não dá para marcar como "não é paciente".' }, sig);
    assert.equal(env.admin.calls("non_patient_contacts").length, 0);
    assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
  }
});

test("paciente com prontuário (status diferente de interessado/arquivado) bloqueia a marcação", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", { data: [draft({ patient_id: "p1" })] });
  env.admin.on("patients", "select", { data: [{ id: "p1", status: "ativo" }] });
  const r = await N.markContactNotPatient(mark());
  assert.deepEqual(r, { success: false, error: 'Este contato já é paciente com prontuário. Não dá para marcar como "não é paciente".' });
  assert.equal(env.admin.calls("non_patient_contacts").length, 0);
});

test("feliz: marca o telefone, arquiva só rascunhos abertos e paciente interessado, registra auditoria", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", {
    data: [
      draft({ id: "d1", status: "pending", patient_id: "p1" }),
      draft({ id: "d2", status: "extracted", patient_id: "p1" }),
      draft({ id: "d3", status: "validated" }),
      draft({ id: "d4", status: "failed" }),
      draft({ id: "d5", status: "processing" }),
    ],
  });
  env.admin.on("patients", "select", { data: [{ id: "p1", status: "interessado" }, { id: "p2", status: "arquivado" }] });
  env.admin.on("non_patient_contacts", "upsert", { data: { id: "m1" } });
  const r = await N.markContactNotPatient(mark({ phone: "  +5511999990000 ", reasonValue: "fornecedor", detail: " gráfica " }));
  assert.deepEqual(r, { success: true, reason: "Fornecedor / parceiro: gráfica" });

  const sel = env.admin.calls("registration_drafts", "select")[0];
  assert.deepEqual(filterOf(sel, "eq", "source"), ["source", "whatsapp"]);
  assert.deepEqual(filterOf(sel, "eq", "source_phone"), ["source_phone", "+5511999990000"]);
  assert.deepEqual(filterOf(sel, "neq"), ["status", "rejected"]);

  const up = env.admin.calls("non_patient_contacts", "upsert")[0];
  assert.deepEqual(up.payload, {
    clinic_id: CLINIC,
    phone: "+5511999990000",
    reason: "Fornecedor / parceiro: gráfica",
    marked_by: "user-1",
    marked_at: NOW_ISO,
    archived_patient_id: "p1",
  });
  assert.deepEqual(up.upsertOpts, { onConflict: "clinic_id,phone" });

  const du = env.admin.calls("registration_drafts", "update");
  assert.equal(du.length, 1);
  assert.deepEqual(du[0].payload, {
    status: "rejected",
    rejected_at: NOW_ISO,
    rejected_by: "user-1",
    reject_reason: "Não é paciente: Fornecedor / parceiro: gráfica",
  });
  assert.deepEqual(filterOf(du[0], "in"), ["id", ["d1", "d2", "d4", "d5"]]);

  const pu = env.admin.calls("patients", "update");
  assert.equal(pu.length, 1);
  assert.deepEqual(pu[0].payload, { status: "arquivado" });
  assert.deepEqual(filterOf(pu[0], "in"), ["id", ["p1"]]);
  assert.deepEqual(filterOf(pu[0], "eq"), ["status", "interessado"]);

  const audit = env.admin.calls("audit_log", "insert")[0].payload as Record<string, unknown>;
  assert.equal(audit.action, "non_patient_marked");
  assert.equal(audit.row_id, "m1");
  assert.equal(audit.actor_id, "user-1");
  assert.deepEqual(audit.after, {
    phone: "+5511999990000",
    reason: "Fornecedor / parceiro: gráfica",
    rejected_drafts: ["d1", "d2", "d4", "d5"],
    archived_patients: ["p1"],
  });
  assert.deepEqual(env.revalidated, ["/recepcao", "/recepcao/fila", "/recepcao/pacientes/pendencias", "/recepcao/atendimento", "/supervisao"]);

  // a marcação do telefone vem antes de arquivar rascunho/paciente
  const order = env.admin.log.map((c) => `${c.table}.${c.op}`);
  assert.ok(order.indexOf("non_patient_contacts.upsert") < order.indexOf("registration_drafts.update"));
  assert.ok(order.indexOf("registration_drafts.update") < order.indexOf("patients.update"));
  assert.ok(order.indexOf("patients.update") < order.indexOf("audit_log.insert"));
});

test("sem rascunho aberto e sem interessado: só marca o telefone (archived_patient_id null) e audita", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", { data: [draft({ status: "validated" })] });
  env.admin.on("non_patient_contacts", "upsert", { data: { id: "m1" } });
  assert.equal((await N.markContactNotPatient(mark())).success, true);
  assert.equal((env.admin.calls("non_patient_contacts", "upsert")[0].payload as { archived_patient_id: unknown }).archived_patient_id, null);
  assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
  assert.equal(env.admin.calls("patients", "update").length, 0);
  assert.equal(env.admin.calls("patients", "select").length, 0);
  assert.equal(env.admin.calls("audit_log", "insert").length, 1);
});

test("paciente já arquivado não é arquivado de novo nem vira archived_patient_id", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", { data: [draft({ patient_id: "p2" })] });
  env.admin.on("patients", "select", { data: [{ id: "p2", status: "arquivado" }] });
  env.admin.on("non_patient_contacts", "upsert", { data: { id: "m1" } });
  assert.equal((await N.markContactNotPatient(mark())).success, true);
  assert.equal((env.admin.calls("non_patient_contacts", "upsert")[0].payload as { archived_patient_id: unknown }).archived_patient_id, null);
  assert.equal(env.admin.calls("patients", "update").length, 0);
});

test("falha ao gravar a marcação: mensagem amigável e NADA é arquivado nem auditado", async () => {
  asStaff();
  env.admin.on("registration_drafts", "select", { data: [draft()] });
  env.admin.on("non_patient_contacts", "upsert", { error: { message: "boom" } });
  assert.deepEqual(await N.markContactNotPatient(mark()), { success: false, error: "Não foi possível marcar agora. Tente de novo." });
  assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
  assert.equal(env.admin.calls("audit_log").length, 0);
  assert.deepEqual(env.revalidated, []);
  // upsert sem linha de retorno também conta como falha
  resetEnv();
  asStaff();
  assert.equal((await N.markContactNotPatient(mark())).success, false);
});

// ───────────────────────── unmarkContactNotPatient ─────────────────────────

const markRow = (over: Record<string, unknown> = {}) => ({ id: "m1", reason: "Só dúvida / informação", archived_patient_id: "p1", marked_at: "2026-11-20T00:00:00Z", ...over });

test("desmarcar: validações e telefone sem marcação é sucesso silencioso", async () => {
  asStaff();
  assert.deepEqual(await N.unmarkContactNotPatient(""), { success: false, error: "Contato sem telefone." });
  assert.deepEqual(await N.unmarkContactNotPatient("+5511999990000"), { success: true });
  assert.equal(env.admin.calls("non_patient_contacts", "delete").length, 0);
  assert.deepEqual(env.revalidated, []);
});

test("desmarcar feliz: apaga a marca, devolve o paciente a interessado e reabre o rascunho arquivado pela marcação", async () => {
  asStaff();
  env.admin.on("non_patient_contacts", "select", { data: markRow() });
  env.admin.queue("registration_drafts", "select", { data: null }, { data: { id: "d9", extracted: { x: 1 } } });
  assert.deepEqual(await N.unmarkContactNotPatient("+5511999990000"), { success: true });

  const del = env.admin.calls("non_patient_contacts", "delete")[0];
  assert.deepEqual(filterOf(del, "eq"), ["id", "m1"]);
  const pu = env.admin.calls("patients", "update")[0];
  assert.deepEqual(pu.payload, { status: "interessado" });
  assert.deepEqual(pu.filters.map((f) => f.args), [["id", "p1"], ["status", "arquivado"]]);

  const sels = env.admin.calls("registration_drafts", "select");
  assert.deepEqual(filterOf(sels[0], "in"), ["status", ["pending", "processing", "extracted", "failed"]]);
  assert.deepEqual(filterOf(sels[1], "like"), ["reject_reason", "Não é paciente:%"]);
  assert.deepEqual(filterOf(sels[1], "order"), ["rejected_at", { ascending: false }]);

  const du = env.admin.calls("registration_drafts", "update")[0];
  assert.deepEqual(du.payload, { status: "extracted", rejected_at: null, rejected_by: null, reject_reason: null });
  assert.deepEqual(filterOf(du, "eq"), ["id", "d9"]);

  const audit = env.admin.calls("audit_log", "insert")[0].payload as Record<string, unknown>;
  assert.equal(audit.action, "non_patient_unmarked");
  assert.deepEqual(audit.before, { phone: "+5511999990000", reason: "Só dúvida / informação", marked_at: "2026-11-20T00:00:00Z" });
  assert.deepEqual(audit.after, { restored_patient: "p1", reopened_draft: "d9" });
  assert.equal(env.revalidated.length, 5);
});

test("desmarcar: rascunho sem extração volta como 'pending'", async () => {
  asStaff();
  env.admin.on("non_patient_contacts", "select", { data: markRow({ archived_patient_id: null }) });
  env.admin.queue("registration_drafts", "select", { data: null }, { data: { id: "d9", extracted: null } });
  await N.unmarkContactNotPatient("+5511999990000");
  assert.equal((env.admin.calls("registration_drafts", "update")[0].payload as { status: string }).status, "pending");
  assert.equal(env.admin.calls("patients", "update").length, 0);
});

test("desmarcar: se já existe outro rascunho aberto no telefone, NÃO reabre o arquivado", async () => {
  asStaff();
  env.admin.on("non_patient_contacts", "select", { data: markRow() });
  env.admin.queue("registration_drafts", "select", { data: { id: "novo" } });
  await N.unmarkContactNotPatient("+5511999990000");
  assert.equal(env.admin.calls("registration_drafts", "select").length, 1);
  assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
  const audit = env.admin.calls("audit_log", "insert")[0].payload as { after: { reopened_draft: unknown } };
  assert.equal(audit.after.reopened_draft, null);
});

test("desmarcar: sem rascunho arquivado por marcação, nada é reaberto", async () => {
  asStaff();
  env.admin.on("non_patient_contacts", "select", { data: markRow() });
  await N.unmarkContactNotPatient("+5511999990000");
  assert.equal(env.admin.calls("registration_drafts", "update").length, 0);
});

// ───────────────────────── createInteressadoAction ─────────────────────────

const input = (over: Record<string, unknown> = {}) => ({
  fullName: "  Maria Silva ",
  birthDate: "2020-05-10",
  guardianName: " Ana Silva ",
  guardianPhone: " 11999990000 ",
  planChoice: "particular",
  privateSpecialties: ["fonoaudiologia"],
  ...over,
});

function okInserts() {
  env.server.on("patients", "insert", { data: { id: "p-new" } });
}

test("cadastro: validações em ordem (nome, telefone, nascimento, e-mail, plano) antes de qualquer gravação", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ fullName: "  " }, "Nome do paciente é obrigatório."],
    [{ guardianPhone: " " }, "Telefone do responsável é obrigatório."],
    [{ birthDate: "" }, "Data de nascimento é obrigatória."],
    [{ guardianEmail: "sem-arroba" }, "E-mail do responsável inválido."],
    [{ planChoice: "abc" }, "Escolha o plano: Particular ou o convênio."],
    [{ planChoice: "a_definir" }, "Escolha o plano: Particular ou o convênio."],
    [{ privateSpecialties: [] }, "Marque o que o paciente fechou."],
  ];
  for (const [over, msg] of cases) {
    const r = await R.createInteressadoAction(input(over));
    assert.deepEqual(r, { success: false, error: msg });
  }
  assert.equal(env.server.log.length, 0);
  // e-mail em branco é aceito (vira null)
  okInserts();
  assert.equal((await R.createInteressadoAction(input({ guardianEmail: "   " }))).success, true);
});

test("cadastro feliz particular: nasce paciente em 'avaliacao', responsável financeiro/emergência e especialidades gravadas", async () => {
  okInserts();
  env.server.on("patients", "update", { data: null });
  const r = await R.createInteressadoAction(input({ guardianEmail: " Ana@Mail.COM ", chiefComplaint: " atraso na fala ", guardianRelationship: "Mãe" }));
  assert.deepEqual(r, { success: true, patientId: "p-new" });
  assert.deepEqual(env.server.calls("patients", "insert")[0].payload, {
    clinic_id: CLINIC,
    full_name: "Maria Silva",
    birth_date: "2020-05-10",
    status: "avaliacao",
    entry_source: "Recepção",
    complaint: "atraso na fala",
  });
  assert.deepEqual(env.server.calls("guardians", "insert")[0].payload, {
    patient_id: "p-new",
    full_name: "Ana Silva",
    phone: "11999990000",
    email: "ana@mail.com",
    relationship: "Mãe",
    is_emergency_contact: true,
    is_financial: true,
  });
  assert.deepEqual(merge.calls, ["p-new"]);
  assert.deepEqual(particular.calls, [["p-new", true]]);
  assert.deepEqual(env.server.calls("patients", "update")[0].payload, { private_specialties: ["fonoaudiologia"] });
  assert.deepEqual(env.revalidated, ["/recepcao|layout"]);
});

test("cadastro: origem informada vira entry_source; queixa vazia vira null; responsável sem nome e sem parentesco usam os padrões", async () => {
  okInserts();
  await R.createInteressadoAction(input({ origin: "Instagram", chiefComplaint: "  ", guardianName: "  ", guardianRelationship: "" }));
  const p = env.server.calls("patients", "insert")[0].payload as Record<string, unknown>;
  assert.equal(p.entry_source, "Instagram");
  assert.equal(p.complaint, null);
  const g = env.server.calls("guardians", "insert")[0].payload as Record<string, unknown>;
  assert.equal(g.full_name, "Responsável de Maria Silva");
  assert.equal(g.relationship, "Responsável");
  assert.equal(g.email, null);
});

test("cadastro: falha ao criar o paciente devolve a mensagem do banco e não cria responsável", async () => {
  env.server.on("patients", "insert", { error: { message: "duplicate key" } });
  assert.deepEqual(await R.createInteressadoAction(input()), { success: false, error: "duplicate key" });
  assert.equal(env.server.calls("guardians").length, 0);
  assert.deepEqual(env.revalidated, []);
  env.server.on("patients", "insert", { error: {} });
  assert.deepEqual(await R.createInteressadoAction(input()), { success: false, error: "Falha ao criar paciente." });
});

test("cadastro: falha no responsável devolve success:true COM aviso, sem mesclar duplicados, sem plano e sem revalidar (PINADO)", async () => {
  okInserts();
  env.server.on("guardians", "insert", { error: { message: "x" } });
  const r = await R.createInteressadoAction(input({ planChoice: "particular" }));
  // PINADO: o paciente fica criado sem responsável, retorna sucesso com `error` e pula merge/plano/revalidatePath.
  assert.deepEqual(r, {
    success: true,
    patientId: "p-new",
    error: "Paciente cadastrado, mas houve um erro ao salvar o responsável — complete pela ficha do paciente.",
  });
  assert.equal(merge.calls.length, 0);
  assert.equal(particular.calls.length, 0);
  assert.deepEqual(env.revalidated, []);
});

test("cadastro: devolve o id do SOBREVIVENTE da mescla e aplica o plano nele", async () => {
  okInserts();
  merge.survivor = "p-velho";
  const r = await R.createInteressadoAction(input({ planChoice: "particular" }));
  assert.deepEqual(r, { success: true, patientId: "p-velho" });
  assert.deepEqual(particular.calls, [["p-velho", true]]);
});

test("cadastro Particular: falha ao marcar particular vira aviso (success continua true)", async () => {
  okInserts();
  particular.result = { success: false, error: "sem permissão" };
  const r = await R.createInteressadoAction(input({ planChoice: "particular" }));
  assert.deepEqual(r, { success: true, patientId: "p-new", error: "sem permissão" });
});

test("cadastro com convênio: insere vínculo só se o paciente ainda não tem convênio", async () => {
  okInserts();
  env.server.on("patient_insurance", "select", { data: [] });
  const r = await R.createInteressadoAction(input({ planChoice: INSURER }));
  assert.deepEqual(r, { success: true, patientId: "p-new" });
  assert.deepEqual(env.server.calls("patient_insurance", "insert")[0].payload, { patient_id: "p-new", insurer_id: INSURER });

  resetEnv();
  okInserts();
  env.server.on("patient_insurance", "select", { data: [{ id: "pi1" }] });
  await R.createInteressadoAction(input({ planChoice: INSURER }));
  assert.equal(env.server.calls("patient_insurance", "insert").length, 0);
});

test("cadastro com convênio: falha ao gravar o plano vira aviso com próxima ação", async () => {
  okInserts();
  env.server.on("patient_insurance", "select", { data: [] });
  env.server.on("patient_insurance", "insert", { error: { message: "x" } });
  const r = await R.createInteressadoAction(input({ planChoice: INSURER }));
  assert.deepEqual(r, {
    success: true,
    patientId: "p-new",
    error: "Paciente cadastrado, mas o plano não foi salvo. Defina o plano no item da Fila de entrada.",
  });
});

test("cadastro: exceção inesperada (ex.: mescla) vira success:false com a mensagem; não-Error vira texto padrão (PINADO: paciente já criado)", async () => {
  okInserts();
  merge.throws = new Error("merge quebrou");
  assert.deepEqual(await R.createInteressadoAction(input()), { success: false, error: "merge quebrou" });
  assert.equal(env.server.calls("guardians", "insert").length, 1); // PINADO: paciente e responsável já gravados
  merge.throws = "texto";
  assert.deepEqual(await R.createInteressadoAction(input()), { success: false, error: "Erro inesperado ao criar interessado." });
});

test("listIntakeOptions: convênios sem a linha 'Particular' e nunca devolve null", async () => {
  env.server.on("insurers", "select", { data: [{ id: "i1", name: "Bradesco" }, { id: "i2", name: "Particular" }] });
  assert.deepEqual((await R.listIntakeOptions()).insurers, [{ id: "i1", name: "Bradesco" }]);
  const c = env.server.calls("insurers", "select")[0];
  assert.deepEqual(filterOf(c, "eq"), ["clinic_id", CLINIC]);
  assert.deepEqual(filterOf(c, "order"), ["name"]);
  resetEnv();
  assert.deepEqual(await R.listIntakeOptions(), { insurers: [], specialties: [] });
});
