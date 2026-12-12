// Caracterização de app/supervisao/acolhimento/*-actions.ts, parte 2: aprovação
// dos documentos com oferta de horários, rejeição, cancelamento, reenvio,
// confirmação e recusa do agendamento reservado. Trava o comportamento de HOJE.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { installCommonMocks, filterOf, type Call } from "./helpers/acolhimento-drafts-fake-supabase.ts";
import { installSupervisaoMocks, kinds } from "./helpers/acolhimento-drafts-supervisao-mocks.ts";

const ctx = installCommonMocks();
const sup = installSupervisaoMocks(ctx);
const { fx, rec } = sup;

const actions = {
  ...(await import("../app/supervisao/acolhimento/lead-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/document-review-actions.ts")),
  ...(await import("../app/supervisao/acolhimento/appointment-actions.ts")),
};

const NOW = "2026-11-28T12:00:00.000Z";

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

function lead(extra: Record<string, unknown> = {}) {
  return {
    id: "l1",
    clinic_id: "clinic-1",
    status: "pending_supervisor",
    patient_id: "p1",
    patient_full_name: "Davi Átila",
    phone_e164: "+5591988887777",
    insurer_id: null,
    card_number: "CART1",
    plan_name: "Plano X",
    card_valid_until: "2027-12-31",
    procedure_code: "50000470",
    sessions_authorized: 10,
    valid_from: "2026-11-01",
    valid_to: "2026-12-31",
    guide_number: "G-1",
    authorization_password: "S3NH4",
    rejection_count: null,
    ...extra,
  };
}
const SLOTS = [
  { index: 1, label: "Seg 30/11 08:00", starts_at: "2026-11-30T11:00:00Z", ends_at: "2026-11-30T11:50:00Z", therapist_id: "t-auto", room_id: "r-auto", extra: "ignorado" },
  { index: 2, label: "Ter 01/12 09:00", starts_at: "2026-12-01T12:00:00Z", ends_at: "2026-12-01T12:50:00Z", therapist_id: "t-auto2", room_id: "r-auto2" },
];
const file = (id: string, kind: string, review = "approved", doc: string | null = null) => ({
  id,
  storage_path: `intake/l1/${id}.jpg`,
  mime_type: "image/jpeg",
  kind,
  review_status: review,
  document_id: doc,
});

function programDocs(opts: { lead?: Record<string, unknown>; files?: unknown[]; slots?: unknown[] } = {}) {
  ctx.user.on("insurance_intake_leads", "select", { data: lead(opts.lead) });
  ctx.admin.on("insurance_intake_lead_files", "select", { data: opts.files ?? [file("f1", "laudo")] });
  fx.evalSlots = async () => opts.slots ?? SLOTS;
}
const leadUpdates = (client = "user") => ctx.calls({ client, table: "insurance_intake_leads", op: "update" });

// --------------------------------------------------------------------------
// approveIntakeLeadDocuments
// --------------------------------------------------------------------------

test("aprovar documentos: Treino ABA exige terapeuta antes de qualquer consulta", async () => {
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", "", "treino_aba"), { success: false, error: "Selecione o terapeuta." });
  assert.equal(ctx.calls({}).filter((c) => c.table !== "profiles").length, 0);
});

test("aprovar documentos: lead inexistente, fora de pending_supervisor, sem paciente ou sem arquivo aprovado", async () => {
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: false, error: "Acolhimento não encontrado." });
  ctx.reset();
  ctx.asRole("supervisor");
  programDocs({ lead: { status: "awaiting_slot" } });
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: false, error: "Este acolhimento não está aguardando validação de documentos." });
  ctx.reset();
  ctx.asRole("supervisor");
  programDocs({ lead: { patient_id: null } });
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: false, error: "Acolhimento sem paciente vinculado." });
  for (const files of [[], [file("f1", "laudo", "pending")], [file("f1", "laudo", "rejected")], [file("f1", "laudo", "approved", "doc-ja-promovido")]]) {
    ctx.reset();
    ctx.asRole("supervisor");
    programDocs({ files });
    assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), {
      success: false,
      error: "Aprove ao menos um arquivo (Laudo ou Guia) antes de continuar.",
    });
  }
  assert.equal(ctx.events("storage").length, 0);
  assert.equal(rec.pushes.length, 0);
});

test("aprovar documentos: promove arquivos aprovados para documents com a categoria do tipo e caminho <paciente>/<uuid>/<nome>", async () => {
  programDocs({
    files: [file("a", "guia"), file("b", "laudo"), file("c", "carteirinha"), file("d", "outro"), file("e", "laudo", "pending"), file("f", "laudo", "approved", "ja")],
  });
  await actions.approveIntakeLeadDocuments("l1", "", "");
  const inserts = ctx.calls({ client: "user", table: "documents", op: "insert" });
  assert.deepEqual(inserts.map((c) => (c.payload as { category: string }).category), ["autorizacao", "laudo", "carteirinha", "outro"]);
  const first = inserts[0].payload as Record<string, unknown>;
  assert.match(String(first.storage_path), /^p1\/[0-9a-f-]{36}\/a\.jpg$/);
  assert.equal(first.id, String(first.storage_path).split("/")[1]);
  assert.deepEqual({ ...first, id: undefined, storage_path: undefined }, {
    id: undefined,
    patient_id: "p1",
    category: "autorizacao",
    storage_path: undefined,
    uploaded_by: "user-1",
    shared_with_family: false,
    reviewed_at: NOW,
    reviewed_by: "user-1",
    note: "Enviado por WhatsApp — acolhimento oriundo de plano de saúde",
  });
  const back = ctx.calls({ client: "admin", table: "insurance_intake_lead_files", op: "update" });
  assert.equal(back.length, 4);
  assert.deepEqual(filterOf(back[0], "eq", "id"), ["eq", "id", "a"]);
});

test("aprovar documentos: falha ao copiar ou ao inserir documents vira aviso (e remove a copia), sem interromper os outros arquivos", async () => {
  programDocs({ files: [file("a", "laudo"), file("b", "laudo")] });
  ctx.admin.onStorage("copy", (_c) => ({ error: { message: "x" } }));
  const r = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.deepEqual(r, {
    success: false,
    error: "Não foi possível anexar um dos arquivos recebidos pelo WhatsApp. Não foi possível anexar um dos arquivos recebidos pelo WhatsApp.",
  });
  assert.equal(ctx.calls({ table: "documents" }).length, 0);

  ctx.reset();
  ctx.asRole("supervisor");
  programDocs({ files: [file("a", "laudo")] });
  ctx.user.on("documents", "insert", { error: { message: "x" } });
  const r2 = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.deepEqual(r2, { success: false, error: "Não foi possível salvar um dos arquivos no prontuário." });
  const ops = (ctx.events("storage") as unknown as Array<{ op: string }>).map((s) => s.op);
  assert.deepEqual(ops, ["copy", "remove"]);
  assert.equal(ctx.calls({ table: "insurance_intake_lead_files", op: "update" }).length, 0);
});

test("aprovar documentos: PINADO: avisos de arquivo NAO impedem a oferta de horarios, mas o retorno vira success:false com os avisos (mesmo com tudo gravado e enviado)", async () => {
  programDocs();
  ctx.admin.onStorage("copy", { error: { message: "x" } });
  const r = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.equal(r.success, false);
  assert.equal(rec.pushes.length, 1);
  assert.equal(leadUpdates().at(-1)!.payload && (leadUpdates().at(-1)!.payload as { status: string }).status, "awaiting_slot");
});

test("aprovar documentos: sem convenio no lead nao mexe em patient_insurance nem authorizations", async () => {
  programDocs();
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: true });
  assert.equal(ctx.calls({ table: "patient_insurance" }).length, 0);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

test("aprovar documentos: cria vinculo de plano e guia ativa, liga ao lead e promove o paciente", async () => {
  programDocs({ lead: { insurer_id: "ins-1" } });
  ctx.user.on("patient_insurance", "select", { data: null });
  ctx.user.on("patient_insurance", "insert", { data: { id: "pi-new" } });
  ctx.admin.on("insurers", "select", { data: { intake_extraction_profile: null } });
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: true });
  assert.deepEqual(ctx.calls({ table: "patient_insurance", op: "insert" })[0].payload, {
    patient_id: "p1",
    insurer_id: "ins-1",
    card_number: "CART1",
    plan_name: "Plano X",
    card_valid_until: "2027-12-31",
    is_private: false,
  });
  assert.deepEqual(ctx.calls({ table: "authorizations", op: "insert" })[0].payload, {
    patient_insurance_id: "pi-new",
    guide_number: "G-1",
    procedure_code: "50000470",
    sessions_authorized: 10,
    valid_from: "2026-11-01",
    valid_to: "2026-12-31",
    status: "ativa",
    requested_at: NOW,
    document_id: null,
    authorization_password: "S3NH4",
  });
  const link = leadUpdates().find((c) => "authorization_id" in (c.payload as object))!;
  assert.deepEqual(link.payload, { patient_insurance_id: "pi-new", authorization_id: "auth-1" });
  const promote = ctx.calls({ table: "patients", op: "update" })[0];
  assert.deepEqual(promote.payload, { status: "avaliacao" });
  assert.deepEqual(filterOf(promote, "eq", "id"), ["eq", "id", "p1"]);
});

test("aprovar documentos: PINADO: o document_id da guia so entra se o arquivo 'guia' JA estava promovido antes desta chamada (a lista lida no inicio nao e atualizada)", async () => {
  programDocs({ lead: { insurer_id: "ins-1" }, files: [file("g", "guia"), file("g0", "guia", "approved", "doc-antigo")] });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
  ctx.admin.on("insurers", "select", { data: null });
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.equal((ctx.calls({ table: "authorizations", op: "insert" })[0].payload as { document_id: unknown }).document_id, "doc-antigo");

  ctx.reset();
  ctx.asRole("supervisor");
  programDocs({ lead: { insurer_id: "ins-1" }, files: [file("g", "guia")] });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
  ctx.admin.on("insurers", "select", { data: null });
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.equal((ctx.calls({ table: "authorizations", op: "insert" })[0].payload as { document_id: unknown }).document_id, null);
});

test("aprovar documentos: plano ja existente so e atualizado com o que o lead trouxe", async () => {
  programDocs({ lead: { insurer_id: "ins-1", plan_name: null, card_valid_until: null } });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-old" } });
  ctx.admin.on("insurers", "select", { data: null });
  ctx.user.on("authorizations", "insert", { data: { id: "a" } });
  await actions.approveIntakeLeadDocuments("l1", "", "");
  const upd = ctx.calls({ table: "patient_insurance", op: "update" })[0];
  assert.deepEqual(upd.payload, { card_number: "CART1" });
  assert.deepEqual(filterOf(upd, "eq", "id"), ["eq", "id", "pi-old"]);
  assert.equal(ctx.calls({ table: "patient_insurance", op: "insert" }).length, 0);
});

test("aprovar documentos: codigo de procedimento padrao do convenio entra quando o lead nao tem", async () => {
  programDocs({ lead: { insurer_id: "ins-1", procedure_code: null } });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
  ctx.admin.on("insurers", "select", { data: { intake_extraction_profile: { version: 1, procedure_code_default: "AMB-99" } } });
  ctx.user.on("authorizations", "insert", { data: { id: "a" } });
  await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.equal((ctx.calls({ table: "authorizations", op: "insert" })[0].payload as { procedure_code: string }).procedure_code, "AMB-99");
});

test("aprovar documentos: guia incompleta (sem sessoes/vigencia/codigo) vira aviso, liga so o plano ao lead e nao promove", async () => {
  for (const missing of [{ sessions_authorized: 0 }, { sessions_authorized: null }, { valid_from: null }, { valid_to: null }, { procedure_code: null }]) {
    ctx.reset();
    ctx.asRole("supervisor");
    sup.reset();
    programDocs({ lead: { insurer_id: "ins-1", ...missing } });
    ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
    ctx.admin.on("insurers", "select", { data: null });
    const r = await actions.approveIntakeLeadDocuments("l1", "", "");
    assert.deepEqual(r, {
      success: false,
      error: "Guia não cadastrada automaticamente: faltou procedimento, sessões autorizadas ou vigência — cadastre manualmente se necessário.",
    });
    assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
    assert.ok(leadUpdates().some((c) => JSON.stringify(c.payload) === JSON.stringify({ patient_insurance_id: "pi-1" })));
    assert.equal(ctx.calls({ table: "patients" }).length, 0);
    // a oferta de horarios segue mesmo assim
    assert.equal(rec.pushes.length, 1);
  }
});

test("aprovar documentos: erro ao gravar a guia vira aviso e nao liga authorization ao lead nem promove", async () => {
  programDocs({ lead: { insurer_id: "ins-1" } });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
  ctx.admin.on("insurers", "select", { data: null });
  ctx.user.on("authorizations", "insert", { error: { message: "x" } });
  const r = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.deepEqual(r, { success: false, error: "Plano de saúde vinculado, mas não foi possível registrar a guia de autorização." });
  assert.equal(leadUpdates().some((c) => "authorization_id" in (c.payload as object)), false);
  assert.equal(ctx.calls({ table: "patients" }).length, 0);
});

test("aprovar documentos: falha ao criar o vinculo de plano pula a guia, sem aviso", async () => {
  programDocs({ lead: { insurer_id: "ins-1" } });
  ctx.user.on("patient_insurance", "select", { data: null });
  ctx.user.on("patient_insurance", "insert", { error: { message: "x" } });
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: true });
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
});

test("aprovar documentos (avaliacao): oferece os horarios que o SISTEMA calcula (avaliador e sala vindos do calculo, nao do cliente), grava e avisa", async () => {
  programDocs();
  const r = await actions.approveIntakeLeadDocuments("l1", "ignorado", "ignorada");
  assert.deepEqual(r, { success: true });
  assert.deepEqual(rec.evalSlotCalls[0].slice(1), ["clinic-1"]);
  const expected = SLOTS.map(({ index, label, starts_at, ends_at, therapist_id, room_id }) => ({ index, label, starts_at, ends_at, therapist_id, room_id }));
  assert.deepEqual(rec.awaiting, [{ leadId: "l1", phone: "+5591988887777", slots: expected }]);
  assert.equal(rec.pushes.length, 1);
  assert.equal(
    rec.pushes[0].text,
    "✅ *Documentos aprovados!*\n\nOs documentos de *Davi Átila* foram conferidos pela nossa equipe. Escolha o horário da avaliação respondendo com o *número*:\n\n*1* - Seg 30/11 08:00\n*2* - Ter 01/12 09:00\n\nResponda apenas com o número escolhido.",
  );
  const last = leadUpdates().at(-1)!;
  assert.deepEqual(last.payload, {
    status: "awaiting_slot",
    offered_slots: expected,
    slots_sent_at: NOW,
    docs_reviewed_at: NOW,
    docs_reviewed_by: "user-1",
  });
  assert.deepEqual(filterOf(last, "eq", "id"), ["eq", "id", "l1"]);
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_leads",
    row_id: "l1",
    action: "intake_docs_approved",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { warnings: [] },
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
  // ordem: guarda a espera do bot, depois avisa a familia, depois marca o lead
  const order = kinds(ctx);
  assert.ok(order.indexOf("awaiting") < order.indexOf("push"));
  assert.ok(order.indexOf("push") < order.lastIndexOf("user:insurance_intake_leads:update"));
});

test("aprovar documentos: PINADO: sem horarios livres devolve erro, mas documentos ja promovidos e guia ja gravada permanecem e o lead segue em pending_supervisor (sem rollback, sem auditoria)", async () => {
  programDocs({ lead: { insurer_id: "ins-1" }, slots: [] });
  ctx.user.on("patient_insurance", "select", { data: { id: "pi-1" } });
  ctx.admin.on("insurers", "select", { data: null });
  ctx.user.on("authorizations", "insert", { data: { id: "auth-1" } });
  const r = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.deepEqual(r, { success: false, error: "Sem horários livres para avaliação nos próximos dias — libere agenda de um avaliador ou uma sala de avaliação." });
  assert.equal(ctx.calls({ table: "documents", op: "insert" }).length, 1);
  assert.equal(ctx.calls({ table: "authorizations", op: "insert" }).length, 1);
  assert.equal(leadUpdates().some((c) => (c.payload as { status?: string }).status === "awaiting_slot"), false);
  assert.equal(rec.awaiting.length, 0);
  assert.equal(rec.pushes.length, 0);
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
  assert.equal(ctx.revalidated.length, 0);
});

test("aprovar documentos (REGRA 3): reaprovar o mesmo lead depois de awaiting_slot nao reenvia oferta nem duplica documentos/guia", async () => {
  programDocs({ lead: { status: "awaiting_slot", insurer_id: "ins-1" } });
  assert.deepEqual(await actions.approveIntakeLeadDocuments("l1", "", ""), { success: false, error: "Este acolhimento não está aguardando validação de documentos." });
  assert.equal(ctx.calls({ table: "documents" }).length, 0);
  assert.equal(ctx.calls({ table: "authorizations" }).length, 0);
  assert.equal(rec.pushes.length, 0);
  assert.equal(rec.awaiting.length, 0);
});

test("aprovar documentos (Treino ABA): busca vagas em turma com a duracao do tipo de atendimento (padrao 120) e usa a sala da turma", async () => {
  programDocs();
  ctx.admin.on("appointment_types", "select", { data: { duration_minutes: 90 } });
  fx.abaSlots = async () => [
    { label: "Qua 02/12 08:00", startsAtIso: "2026-12-02T11:00:00Z", endsAtIso: "2026-12-02T13:00:00Z", roomId: "r-turma", roomName: "Sala ABA 1", classId: "cls-1" },
  ];
  ctx.admin.onRpc("aba_training_balance", { data: [{ blocks_available: 2 }] });
  const r = await actions.approveIntakeLeadDocuments("l1", "t-escolhido", "r-ignorada", "treino_aba");
  assert.deepEqual(r, { success: true });
  assert.deepEqual(rec.abaSlotCalls[0][1], { clinicId: "clinic-1", durationMinutes: 90, limit: 3, maxPerDay: 1 });
  assert.equal(rec.evalSlotCalls.length, 0);
  const slots = rec.awaiting[0].slots as Array<Record<string, unknown>>;
  assert.deepEqual(slots, [
    {
      index: 1,
      label: "Qua 02/12 08:00 · bloco de 2h em Sala ABA 1",
      starts_at: "2026-12-02T11:00:00Z",
      ends_at: "2026-12-02T13:00:00Z",
      therapist_id: "t-escolhido",
      room_id: "r-turma",
      aba_class_id: "cls-1",
    },
  ]);
  const tq = ctx.calls({ table: "appointment_types" })[0];
  assert.deepEqual(filterOf(tq, "eq", "aba_role"), ["eq", "aba_role", "treino"]);
  assert.deepEqual(filterOf(tq, "eq", "active"), ["eq", "active", true]);
  assert.match(rec.pushes[0].text, /O \*Treino ABA\* acontece em bloco de \*2 horas\* \(3 sessões de 40min\), em turma\./);
  const rpc = ctx.events("rpc")[0] as unknown as { name: string; args: unknown };
  assert.deepEqual([rpc.name, rpc.args], ["aba_training_balance", { p_patient_id: "p1" }]);
});

test("aprovar documentos (Treino ABA): duracao padrao 120 sem tipo cadastrado; sem vaga em turma devolve mensagem propria", async () => {
  programDocs();
  fx.abaSlots = async () => [];
  const r = await actions.approveIntakeLeadDocuments("l1", "t1", "", "treino_aba");
  assert.deepEqual(r, { success: false, error: "Sem vaga nas turmas de Treino ABA nos próximos dias — abra uma turma ou libere vaga antes de enviar." });
  assert.equal((rec.abaSlotCalls[0][1] as { durationMinutes: number }).durationMinutes, 120);
  assert.equal(ctx.events("rpc").length, 0);
});

test("aprovar documentos (Treino ABA): saldo de blocos menor que 1 (ou resposta nao-lista) vira aviso, mas a oferta sai", async () => {
  for (const data of [[{ blocks_available: 0 }], [], null, { blocks_available: 5 }]) {
    ctx.reset();
    ctx.asRole("supervisor");
    sup.reset();
    programDocs();
    fx.abaSlots = async () => [{ label: "L", startsAtIso: "a", endsAtIso: "b", roomId: "r", roomName: "S", classId: "c" }];
    ctx.admin.onRpc("aba_training_balance", { data });
    const r = await actions.approveIntakeLeadDocuments("l1", "t1", "", "treino_aba");
    assert.deepEqual(r, {
      success: false,
      error: "Paciente ainda sem saldo nas guias ABA para um bloco de 2h — confira as guias antes da sessão acontecer.",
    });
    assert.equal(rec.pushes.length, 1);
  }
});

test("aprovar documentos: falha no envio do WhatsApp vira aviso, mas o lead JA fica em awaiting_slot com as vagas gravadas", async () => {
  programDocs();
  fx.push = async () => ({ success: false });
  const r = await actions.approveIntakeLeadDocuments("l1", "", "");
  assert.deepEqual(r, { success: false, error: "Documentos aprovados, mas não foi possível enviar a lista de horários por WhatsApp agora." });
  assert.equal((leadUpdates().at(-1)!.payload as { status: string }).status, "awaiting_slot");
  assert.deepEqual(
    (ctx.calls({ table: "audit_log", op: "insert" })[0].payload as { after: unknown }).after,
    { warnings: ["Documentos aprovados, mas não foi possível enviar a lista de horários por WhatsApp agora."] },
  );
});

// --------------------------------------------------------------------------
// rejectIntakeLeadDocuments
// --------------------------------------------------------------------------

test("rejeitar documentos: lead inexistente ou fora de pending_supervisor", async () => {
  assert.deepEqual(await actions.rejectIntakeLeadDocuments("l1", "ilegivel"), { success: false, error: "Acolhimento não encontrado." });
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ status: "awaiting_slot" }) });
  assert.deepEqual(await actions.rejectIntakeLeadDocuments("l1", "ilegivel"), { success: false, error: "Este acolhimento não está aguardando validação de documentos." });
  assert.equal(ctx.calls({ client: "admin" }).length, 0);
  assert.equal(rec.pushes.length, 0);
});

test("rejeitar documentos: rejeita so os arquivos pendentes, volta o bot para o passo de documentos, conta a rejeicao e avisa com o motivo", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ rejection_count: 2 }) });
  const r = await actions.rejectIntakeLeadDocuments("l1", "vencido", "  falta o verso da carteirinha  ");
  assert.deepEqual(r, { success: true });
  const files = ctx.calls({ client: "admin", table: "insurance_intake_lead_files", op: "update" })[0];
  assert.deepEqual(files.payload, { review_status: "rejected", reviewed_at: NOW, reviewed_by: "user-1" });
  assert.deepEqual(filterOf(files, "eq", "lead_id"), ["eq", "lead_id", "l1"]);
  assert.deepEqual(filterOf(files, "eq", "review_status"), ["eq", "review_status", "pending"]);
  const sess = ctx.calls({ table: "chatbot_sessions", op: "update" })[0];
  assert.deepEqual(sess.payload, { current_step: "intake_awaiting_documents", updated_at: NOW });
  assert.deepEqual(filterOf(sess, "eq", "phone_number"), ["eq", "phone_number", "+5591988887777"]);
  assert.deepEqual(filterOf(sess, "eq", "lead_id"), ["eq", "lead_id", "l1"]);
  assert.deepEqual(leadUpdates()[0].payload, { status: "awaiting_documents", rejection_count: 3, docs_reviewed_at: NOW, docs_reviewed_by: "user-1" });
  assert.equal(
    rec.pushes[0].text,
    "Olá! Sobre os documentos de *Davi Átila*: a carteirinha/guia enviada está vencida. falta o verso da carteirinha Pode enviar novamente por aqui? 🙏",
  );
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_leads",
    row_id: "l1",
    action: "intake_docs_rejected",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { reason: "vencido" },
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("rejeitar documentos: motivo desconhecido cai em 'outro'; detalhe vazio some; rejection_count nulo vira 1; nome ausente vira 'seu(sua) filho(a)'", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ patient_full_name: null, rejection_count: null }) });
  await actions.rejectIntakeLeadDocuments("l1", "qualquer-coisa", "   ");
  assert.equal((leadUpdates()[0].payload as { rejection_count: number }).rejection_count, 1);
  assert.equal(
    rec.pushes[0].text,
    "Olá! Sobre os documentos de *seu(sua) filho(a)*: precisamos que você reenvie os documentos. Pode enviar novamente por aqui? 🙏",
  );
});

test("rejeitar documentos: detalhe e cortado em 300 caracteres", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  await actions.rejectIntakeLeadDocuments("l1", "outro", "x".repeat(500));
  assert.ok(rec.pushes[0].text.includes("x".repeat(300) + " Pode"));
  assert.equal(rec.pushes[0].text.includes("x".repeat(301)), false);
});

test("rejeitar documentos: telefone ausente consulta a sessao com string vazia (PINADO)", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ phone_e164: null }) });
  await actions.rejectIntakeLeadDocuments("l1", "ilegivel");
  assert.deepEqual(filterOf(ctx.calls({ table: "chatbot_sessions" })[0], "eq", "phone_number"), ["eq", "phone_number", ""]);
});

test("rejeitar documentos: falha no WhatsApp avisa que a rejeicao foi registrada e mantem tudo gravado", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead() });
  fx.push = async () => ({ success: false });
  assert.deepEqual(await actions.rejectIntakeLeadDocuments("l1", "ilegivel"), {
    success: false,
    error: "Rejeição registrada, mas não foi possível avisar por WhatsApp agora.",
  });
  assert.equal(leadUpdates().length, 1);
  assert.equal(ctx.calls({ table: "audit_log", op: "insert" }).length, 1);
});

// --------------------------------------------------------------------------
// cancelIntakeLead
// --------------------------------------------------------------------------

test("cancelar: lead inexistente, ja agendado ou ja cancelado", async () => {
  assert.deepEqual(await actions.cancelIntakeLead("l1"), { success: false, error: "Acolhimento não encontrado." });
  for (const status of ["scheduled", "cancelled"]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: lead({ status }) });
    assert.deepEqual(await actions.cancelIntakeLead("l1"), { success: false, error: "Este acolhimento não pode mais ser cancelado." });
    assert.equal(ctx.calls({ op: "update" }).length, 0);
  }
});

test("cancelar: marca cancelled com motivo/autor/data, reseta o bot, arquiva paciente sem agendamento, apaga arquivos nao promovidos e audita", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ status: "awaiting_slot" }) });
  ctx.admin.on("appointments", "select", { count: 0 });
  ctx.admin.on("insurance_intake_lead_files", "select", { data: [{ storage_path: "intake/a.jpg", document_id: null }, { storage_path: "p/doc.pdf", document_id: "d" }] });
  assert.deepEqual(await actions.cancelIntakeLead("l1", "família desistiu"), { success: true });
  assert.deepEqual(leadUpdates()[0].payload, { status: "cancelled", status_reason: "família desistiu", cancelled_at: NOW, cancelled_by: "user-1" });
  const sess = ctx.calls({ table: "chatbot_sessions", op: "update" })[0];
  assert.deepEqual(sess.payload, { current_step: "idle" });
  assert.deepEqual(filterOf(sess, "eq", "lead_id"), ["eq", "lead_id", "l1"]);
  const arch = ctx.calls({ client: "admin", table: "patients", op: "update" })[0];
  assert.deepEqual(arch.payload, { status: "arquivado" });
  assert.deepEqual(filterOf(arch, "eq", "id"), ["eq", "id", "p1"]);
  assert.deepEqual(filterOf(arch, "eq", "entry_source"), ["eq", "entry_source", "acolhimento_plano_saude"]);
  const storage = ctx.events("storage") as unknown as Array<{ op: string; args: unknown[] }>;
  assert.deepEqual(storage.map((s) => [s.op, s.args[0]]), [["remove", ["intake/a.jpg"]]]);
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_leads",
    row_id: "l1",
    action: "intake_lead_cancelled",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { reason: "família desistiu" },
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("cancelar: paciente com agendamento NAO e arquivado; sem motivo grava null; sem telefone nao mexe no bot; sem paciente nao consulta agenda", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ status: "pending_confirmation" }) });
  ctx.admin.on("appointments", "select", { count: 2 });
  await actions.cancelIntakeLead("l1");
  assert.equal(ctx.calls({ client: "admin", table: "patients", op: "update" }).length, 0);
  assert.equal((leadUpdates()[0].payload as { status_reason: unknown }).status_reason, null);

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: lead({ phone_e164: null, patient_id: null }) });
  await actions.cancelIntakeLead("l1");
  assert.equal(ctx.calls({ table: "chatbot_sessions" }).length, 0);
  assert.equal(ctx.calls({ table: "appointments" }).length, 0);
});

// --------------------------------------------------------------------------
// resendIntakeSlots
// --------------------------------------------------------------------------

test("reenviar horarios: so quando esta aguardando escolha e ha vagas gravadas", async () => {
  assert.deepEqual(await actions.resendIntakeSlots("l1"), { success: false, error: "Acolhimento não encontrado." });
  for (const row of [{ status: "pending_supervisor", offered_slots: [{ index: 1, label: "x" }] }, { status: "awaiting_slot", offered_slots: null }]) {
    ctx.reset();
    ctx.asRole("supervisor");
    ctx.user.on("insurance_intake_leads", "select", { data: { patient_full_name: "Davi", ...row } });
    assert.deepEqual(await actions.resendIntakeSlots("l1"), { success: false, error: "Este acolhimento não está aguardando escolha de horário." });
  }
  assert.equal(rec.pushes.length, 0);
});

test("reenviar horarios: texto de avaliacao ou de Treino ABA conforme as vagas gravadas; falha vira erro", async () => {
  ctx.user.on("insurance_intake_leads", "select", {
    data: { status: "awaiting_slot", patient_full_name: "Davi", offered_slots: [{ index: 1, label: "Seg 08:00" }, { index: 2, label: "Ter 09:00" }] },
  });
  assert.deepEqual(await actions.resendIntakeSlots("l1"), { success: true });
  assert.equal(
    rec.pushes[0].text,
    "Lembrando: os horários disponíveis para a avaliação de *Davi* são:\n\n*1* - Seg 08:00\n*2* - Ter 09:00\n\nResponda apenas com o número escolhido.",
  );

  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: { status: "awaiting_slot", patient_full_name: null, offered_slots: [{ index: 1, label: "Qua", aba_class_id: "c1" }] } });
  fx.push = async () => ({ success: false });
  assert.deepEqual(await actions.resendIntakeSlots("l1"), { success: false, error: "Não foi possível reenviar a mensagem agora." });
  assert.match(rec.pushes.at(-1)!.text, /para o Treino ABA \(bloco de 2h\) de \*seu\(sua\) filho\(a\)\*/);
  // reenvio nao grava nada
  assert.equal(ctx.calls({ op: "update" }).length, 0);
});

// --------------------------------------------------------------------------
// confirmIntakeLeadAppointment
// --------------------------------------------------------------------------

const confirmLead = { id: "l1", clinic_id: "clinic-1", patient_id: "p1", patient_full_name: "Davi Átila", appointment_id: "ap1" };

test("confirmar agendamento: lead inexistente e erro da RPC (mensagem da RPC, do banco ou padrao)", async () => {
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), { success: false, error: "Acolhimento não encontrado." });
  ctx.user.on("insurance_intake_leads", "select", { data: confirmLead });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { data: { success: false, error: "Horário já ocupado." } });
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), { success: false, error: "Horário já ocupado." });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { error: { message: "db down" } });
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), { success: false, error: "db down" });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { data: null });
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), { success: false, error: "Erro ao confirmar agendamento." });
  assert.equal(rec.pushes.length, 0);
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
});

test("confirmar agendamento: chama a RPC com o supervisor, monta a mensagem com data no fuso da clinica, audita e revalida", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: confirmLead });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { data: { success: true } });
  ctx.admin.on("appointments", "select", { data: { starts_at: "2026-12-05T13:00:00Z" } });
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), { success: true });
  const rpc = ctx.events("rpc")[0] as unknown as { name: string; args: unknown };
  assert.deepEqual(rpc.args, { p_lead_id: "l1", p_confirmed_by: "user-1" });
  const text = rec.pushes[0].text;
  assert.match(text, /^✅ \*AVALIAÇÃO CONFIRMADA!\*\n\n👤 \*Paciente:\* Davi Átila\n📅 \*Data e horário:\* /);
  // 13:00 UTC = 10:00 em America/Sao_Paulo
  assert.match(text, /sábado/);
  assert.match(text, /5 de dezembro de 2026/);
  assert.match(text, /10:00/);
  assert.match(text, /Traga os documentos originais no dia\./);
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_leads",
    row_id: "l1",
    action: "intake_appointment_confirmed",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: {},
  });
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
});

test("confirmar agendamento: sem horario conhecido a linha de data some; nome ausente vira travessao", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: { ...confirmLead, appointment_id: null, patient_full_name: null } });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { data: { success: true } });
  await actions.confirmIntakeLeadAppointment("l1");
  assert.equal(ctx.calls({ table: "appointments" }).length, 0);
  assert.equal(rec.pushes[0].text, "✅ *AVALIAÇÃO CONFIRMADA!*\n\n👤 *Paciente:* —\n\nTraga os documentos originais no dia. Qualquer dúvida, é só responder por aqui. Até breve!");
});

test("confirmar agendamento: falha no WhatsApp avisa mas a confirmacao e a auditoria ja foram feitas", async () => {
  ctx.user.on("insurance_intake_leads", "select", { data: confirmLead });
  ctx.admin.onRpc("confirm_intake_lead_appointment", { data: { success: true } });
  fx.push = async () => ({ success: false });
  assert.deepEqual(await actions.confirmIntakeLeadAppointment("l1"), {
    success: false,
    error: "Agendamento confirmado, mas não foi possível avisar por WhatsApp agora.",
  });
  assert.equal(ctx.calls({ table: "audit_log", op: "insert" }).length, 1);
});

// --------------------------------------------------------------------------
// rejectIntakeLeadAppointment
// --------------------------------------------------------------------------

const rejLead = { id: "l1", clinic_id: "clinic-1", patient_full_name: "Davi Átila", phone_e164: "+5591988887777", appointment_id: "ap1" };

function programReject(appt: Record<string, unknown> = { therapist_id: "t1", room_id: "r1", aba_class_id: null }) {
  ctx.user.on("insurance_intake_leads", "select", { data: rejLead });
  ctx.admin.on("appointments", "select", { data: appt });
  ctx.admin.onRpc("reject_intake_lead_appointment", { data: { success: true } });
}

test("recusar agendamento: lead inexistente, sem reserva, reserva sumida e erro da RPC", async () => {
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "Acolhimento não encontrado." });
  ctx.user.on("insurance_intake_leads", "select", { data: { ...rejLead, appointment_id: null } });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "Este acolhimento não tem agendamento reservado." });
  ctx.reset();
  ctx.asRole("supervisor");
  ctx.user.on("insurance_intake_leads", "select", { data: rejLead });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "Agendamento reservado não encontrado." });
  ctx.admin.on("appointments", "select", { data: { therapist_id: "t1", room_id: "r1", aba_class_id: null } });
  ctx.admin.onRpc("reject_intake_lead_appointment", { data: { success: false, error: "Já cancelado." } });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "Já cancelado." });
  ctx.admin.onRpc("reject_intake_lead_appointment", { error: { message: "db" } });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "db" });
  ctx.admin.onRpc("reject_intake_lead_appointment", { data: null });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: false, error: "Erro ao recusar agendamento." });
  assert.equal(rec.evalSlotCalls.length, 0);
  assert.equal(ctx.calls({ table: "audit_log" }).length, 0);
});

test("recusar agendamento: cancela via RPC, recalcula 3 novas opcoes de avaliacao, regrava a oferta e reenvia a lista", async () => {
  programReject();
  fx.evalSlots = async () => SLOTS;
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: true });
  const rpc = ctx.events("rpc")[0] as unknown as { name: string; args: unknown };
  assert.deepEqual([rpc.name, rpc.args], ["reject_intake_lead_appointment", { p_lead_id: "l1", p_rejected_by: "user-1" }]);
  assert.deepEqual(rec.evalSlotCalls[0].slice(1), ["clinic-1"]);
  assert.deepEqual(ctx.calls({ table: "audit_log", op: "insert" })[0].payload, {
    table_name: "insurance_intake_leads",
    row_id: "l1",
    action: "intake_appointment_rejected",
    actor_id: "user-1",
    clinic_id: "clinic-1",
    after: { new_slots_found: 2, offer_kind: "avaliacao" },
  });
  assert.equal(rec.awaiting[0].leadId, "l1");
  assert.equal(rec.awaiting[0].phone, "+5591988887777");
  const upd = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" })[0];
  assert.equal((upd.payload as { slots_sent_at: string }).slots_sent_at, NOW);
  assert.equal(((upd.payload as { offered_slots: unknown[] }).offered_slots).length, 2);
  assert.equal(
    rec.pushes[0].text,
    "Precisamos reagendar o horário da avaliação de *Davi Átila*. Seguem novas opções:\n\n*1* - Seg 30/11 08:00\n*2* - Ter 01/12 09:00\n\nResponda apenas com o número escolhido.",
  );
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);
  // a RPC cancela antes de recalcular; a auditoria vem antes de reofertar
  const order = kinds(ctx);
  assert.ok(order.indexOf("rpc") < order.indexOf("admin:audit_log:insert"));
  assert.ok(order.indexOf("admin:audit_log:insert") < order.indexOf("awaiting"));
});

test("recusar agendamento: reserva de Treino ABA reoferece turmas com o mesmo terapeuta e texto de bloco de 2h", async () => {
  programReject({ therapist_id: "t-aba", room_id: "r1", aba_class_id: "cls-9" });
  fx.abaSlots = async () => [{ label: "Qua 08:00", startsAtIso: "a", endsAtIso: "b", roomId: "r-turma", roomName: "ABA 2", classId: "cls-1" }];
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), { success: true });
  assert.equal(rec.evalSlotCalls.length, 0);
  assert.equal((rec.awaiting[0].slots as Array<{ therapist_id: string }>)[0].therapist_id, "t-aba");
  assert.match(rec.pushes[0].text, /^Precisamos reagendar o horário do Treino ABA \(bloco de 2h\) de \*Davi Átila\*\./);
  assert.equal(((ctx.calls({ table: "audit_log" })[0].payload as { after: { offer_kind: string } }).after).offer_kind, "treino_aba");
});

test("recusar agendamento: sem novas vagas a reserva ja foi cancelada, audita e orienta contato manual, sem tocar no bot", async () => {
  programReject();
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), {
    success: false,
    error: "Agendamento recusado, mas não há mais horários livres para esse terapeuta/sala — contate a família manualmente.",
  });
  assert.equal(rec.awaiting.length, 0);
  assert.equal(rec.pushes.length, 0);
  assert.equal(ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" }).length, 0);
  assert.equal(((ctx.calls({ table: "audit_log" })[0].payload as { after: { new_slots_found: number } }).after).new_slots_found, 0);
  assert.deepEqual(ctx.revalidated, ["/supervisao"]);

  ctx.reset();
  ctx.asRole("supervisor");
  programReject({ therapist_id: "t1", room_id: "r1", aba_class_id: "c" });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), {
    success: false,
    error: "Agendamento recusado, mas não há mais vaga nas turmas de Treino ABA — contate a família manualmente.",
  });
});

test("recusar agendamento: falha no WhatsApp avisa que o reagendamento foi processado", async () => {
  programReject();
  fx.evalSlots = async () => SLOTS;
  fx.push = async () => ({ success: false });
  assert.deepEqual(await actions.rejectIntakeLeadAppointment("l1"), {
    success: false,
    error: "Reagendamento processado, mas não foi possível enviar as novas opções por WhatsApp agora.",
  });
  assert.equal(ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" }).length, 1);
});

test("recusar agendamento: PINADO: o status do lead nao e alterado aqui (so a RPC e a oferta mexem); a recusa nao confere o status atual", async () => {
  programReject();
  fx.evalSlots = async () => SLOTS;
  await actions.rejectIntakeLeadAppointment("l1");
  const updates = ctx.calls({ client: "admin", table: "insurance_intake_leads", op: "update" });
  assert.equal(updates.every((c: Call) => !("status" in (c.payload as object))), true);
  assert.equal(filterOf(ctx.calls({ table: "insurance_intake_leads", op: "select" })[0], "eq", "status"), undefined);
});
