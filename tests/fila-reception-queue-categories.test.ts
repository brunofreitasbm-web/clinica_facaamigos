// Teste de caracterização de getReceptionQueue (lib/reception-queue.ts): cada categoria da fila,
// a ordem em que os blocos entram, dono/prazo (attachQueueAssignments) e a classificação
// Autorizações x Pendências. Trava o comportamento de HOJE; não decide se está certo.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildWorld, draftRow, ago, ahead, NOW_MS, NOW_ISO, MIN, HOUR, DAY, type WorldSpec } from "./helpers/fila-fixtures.ts";

const CLINIC = "c0000000-0000-0000-0000-000000000001";

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
});
afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

async function run(spec: WorldSpec) {
  const world = buildWorld(spec);
  const mod = await import("@/lib/reception-queue");
  const items = await mod.getReceptionQueue(world as never);
  return { world, items, mod };
}

const core = (i: Record<string, unknown>) => ({
  id: i.id,
  category: i.category,
  patientId: i.patientId,
  patientName: i.patientName,
  detail: i.detail,
  urgencyLabel: i.urgencyLabel,
  href: i.href,
});

const patientRef = (id: string, name: string) => ({ id, full_name: name, clinic_id: CLINIC });

test("mundo vazio: fila vazia e nenhuma gravação de dono/prazo", async () => {
  const { items, world } = await run({});
  assert.deepEqual(items, []);
  assert.equal(world.callsTo("pending_queue_assignments").length, 0);
  assert.equal(world.callsTo("profiles").length, 0);
});

test("guia vencendo e guia com poucas sessões: ordenação, rótulos e plano padrão", async () => {
  const { items, world } = await run({
    patientsAll: [
      { id: "p1", full_name: "Ana" },
      { id: "p2", full_name: "Bia" },
      { id: "p3", full_name: "Cris" },
    ],
    patientInsurance: [
      { id: "pi1", patient_id: "p1", insurers: { name: "Unimed" } },
      { id: "pi2", patient_id: "p2", insurers: [{ name: "Amil" }] },
      { id: "pi3", patient_id: "p3", insurers: null },
    ],
    activeGuides: [
      { id: "g3", patient_insurance_id: "pi3", procedure_code: "C", guide_number: "3", sessions_used: 0, sessions_authorized: 10, valid_to: "2026-12-05" },
      { id: "g1", patient_insurance_id: "pi1", procedure_code: "A", guide_number: "1", sessions_used: 2, sessions_authorized: 20, valid_to: "2026-12-01" },
      { id: "g2", patient_insurance_id: "pi2", procedure_code: "B", guide_number: "2", sessions_used: 18, sessions_authorized: 20, valid_to: "2027-03-01" },
    ],
  });
  assert.deepEqual(items.map(core), [
    { id: "guia-vence-g1", category: "guia_vencendo", patientId: "p1", patientName: "Ana", detail: "Unimed · vence em 01/12/2026", urgencyLabel: "2026-12-01", href: "/recepcao/pacientes/p1" },
    { id: "guia-vence-g3", category: "guia_vencendo", patientId: "p3", patientName: "Cris", detail: "Plano de Saúde · vence em 05/12/2026", urgencyLabel: "2026-12-05", href: "/recepcao/pacientes/p3" },
    { id: "guia-poucas-g2", category: "guia_poucas_sessoes", patientId: "p2", patientName: "Bia", detail: "Amil · 18 de 20 sessões usadas", urgencyLabel: "2 restantes", href: "/recepcao/pacientes/p2" },
  ]);
  assert.equal(items[0].categoryLabel, "Guia vencendo");
  assert.equal(items[2].categoryLabel, "Guia com poucas sessões");
  const guideCall = world.callsTo("authorizations")[0];
  assert.ok(world.hasFilter(guideCall, "eq", "status", "ativa"));
});

test("guia vencendo: janela é de hoje até hoje+15 dias (fuso da clínica); fora dela só entra por saldo baixo", async () => {
  const { items } = await run({
    patientsAll: [{ id: "p1", full_name: "Ana" }],
    patientInsurance: [{ id: "pi1", patient_id: "p1", insurers: { name: "Unimed" } }],
    activeGuides: [
      { id: "ontem", patient_insurance_id: "pi1", procedure_code: "A", guide_number: null, sessions_used: 0, sessions_authorized: 50, valid_to: "2026-11-26" },
      { id: "hoje", patient_insurance_id: "pi1", procedure_code: "B", guide_number: null, sessions_used: 0, sessions_authorized: 50, valid_to: "2026-11-27" },
      { id: "limite", patient_insurance_id: "pi1", procedure_code: "C", guide_number: null, sessions_used: 0, sessions_authorized: 50, valid_to: "2026-12-12" },
      { id: "alem", patient_insurance_id: "pi1", procedure_code: "D", guide_number: null, sessions_used: 0, sessions_authorized: 50, valid_to: "2026-12-13" },
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["guia-vence-hoje", "guia-vence-limite"]);
});

test("guia: sem pacientes não consulta convênio; sem convênio não consulta guias", async () => {
  const none = await run({});
  assert.equal(none.world.callsTo("patient_insurance").length, 0);
  assert.equal(none.world.callsTo("authorizations").length, 0);

  const noIns = await run({ patientsAll: [{ id: "p1", full_name: "Ana" }] });
  assert.equal(noIns.world.callsTo("patient_insurance").length, 1);
  assert.equal(noIns.world.callsTo("authorizations").length, 0);
  assert.deepEqual(noIns.items, []);
});

test("guia: erro de leitura é engolido e a fila segue sem a categoria", async () => {
  const { items } = await run({
    extra: { patients: () => ({ data: null, error: { message: "boom" } }) },
  });
  assert.deepEqual(items, []);
});

test("cadastro incompleto: ordem por dias parado, href do interessado e exclusões (rascunho aberto, guia ativa)", async () => {
  const base = { evaluated_at: null, first_session_at: null };
  const { items } = await run({
    pendingPatients: [
      { id: "p-novo", full_name: "Novo", status: "avaliacao", created_at: ago(1 * DAY), ...base },
      { id: "p-int", full_name: "Interessada", status: "interessado", created_at: ago(5 * DAY + HOUR), ...base },
      { id: "p-av", full_name: "Avaliacao", status: "avaliacao", created_at: ago(4 * DAY + HOUR), ...base },
      { id: "p-guia", full_name: "ComGuia", status: "avaliacao", created_at: ago(9 * DAY), ...base },
      { id: "p-draft", full_name: "ComRascunho", status: "interessado", created_at: ago(9 * DAY), ...base },
    ],
    activeAuthPatients: ["p-guia"],
    openDraftPatients: ["p-draft"],
  });
  assert.deepEqual(items.map(core), [
    { id: "cadastro-p-int", category: "cadastro_incompleto", patientId: "p-int", patientName: "Interessada", detail: "Parado há 5 dia(s)", urgencyLabel: "5d", href: "/recepcao/pacientes/pendencias" },
    { id: "cadastro-p-av", category: "cadastro_incompleto", patientId: "p-av", patientName: "Avaliacao", detail: "Parado há 4 dia(s)", urgencyLabel: "4d", href: "/recepcao/pacientes/p-av" },
  ]);
  assert.equal(items[0].patientStatus, "interessado");
  assert.equal(items[1].patientStatus, "avaliacao");
});

test("evolução atrasada: horas além do prazo de 24h, sem paciente vinculado", async () => {
  const { items, world } = await run({
    overdueNotes: [
      { appointment_id: "ap1", therapist_id: "t1", therapist_name: "Dra. X", patient_name: "Leo", starts_at: ago(50 * HOUR) },
      { appointment_id: "ap2", therapist_id: "t2", therapist_name: null, patient_name: null, starts_at: ago(25 * HOUR) },
    ],
  });
  assert.deepEqual(world.rpcCalls, [{ name: "list_overdue_session_notes", args: { p_hours_threshold: 24 } }]);
  assert.equal(items.length, 2);
  assert.deepEqual(core(items[0]), {
    id: "evolucao-ap1",
    category: "evolucao_atrasada",
    patientId: null,
    patientName: "Leo",
    detail: `Dra. X · sessão de ${new Date(ago(50 * HOUR)).toLocaleDateString("pt-BR")}`,
    urgencyLabel: "26h atrasada",
    href: "/recepcao",
  });
  assert.equal(items[1].patientName, "—");
  assert.match(String(items[1].detail), /^— · sessão de /);
  assert.equal(items[1].urgencyLabel, "1h atrasada");
});

test("evolução atrasada: dentro do prazo vira 0h (nunca negativo)", async () => {
  const { items } = await run({
    overdueNotes: [{ appointment_id: "ap1", therapist_id: "t1", therapist_name: "T", patient_name: "P", starts_at: ago(2 * HOUR) }],
  });
  assert.equal(items[0].urgencyLabel, "0h atrasada");
});

test("documento vencido: mais dias vencido primeiro, id composto, paciente ausente vira traço", async () => {
  const { items, world } = await run({
    expiredDocs: [
      { category: "laudo", valid_until: "2026-11-25", patients: patientRef("p1", "Ana") },
      { category: "carteirinha", valid_until: "2026-11-01", patients: [patientRef("p2", "Bia")] },
      { category: "guia", valid_until: "2026-11-10", patients: null },
    ],
  });
  assert.deepEqual(items.map(core), [
    { id: "documento-p2-carteirinha-2026-11-01", category: "documento_vencido", patientId: "p2", patientName: "Bia", detail: "carteirinha · venceu em 01/11/2026", urgencyLabel: "26d vencido", href: "/recepcao/pacientes/p2" },
    { id: "documento--guia-2026-11-10", category: "documento_vencido", patientId: "", patientName: "—", detail: "guia · venceu em 10/11/2026", urgencyLabel: "17d vencido", href: "/recepcao/pacientes/" },
    { id: "documento-p1-laudo-2026-11-25", category: "documento_vencido", patientId: "p1", patientName: "Ana", detail: "laudo · venceu em 25/11/2026", urgencyLabel: "2d vencido", href: "/recepcao/pacientes/p1" },
  ]);
  const call = world.callsTo("documents")[0];
  assert.ok(world.hasFilter(call, "lt", "valid_until", "2026-11-27"));
  assert.ok(world.hasFilter(call, "eq", "patients.clinic_id", CLINIC));
});

test("interessado sem retorno: corte de 15 min no banco, minutos de espera e fora quem já está na esteira (regra 3)", async () => {
  const { items, world } = await run({
    interessados: [
      { id: "i1", full_name: "Gui", created_at: ago(40 * MIN) },
      { id: "i2", full_name: "JaNaEsteira", created_at: ago(90 * MIN) },
    ],
    openDraftPatients: ["i2"],
  });
  assert.deepEqual(items.map(core), [
    { id: "interessado-i1", category: "interessado_sem_retorno", patientId: "i1", patientName: "Gui", detail: "Cadastrado há 40 min sem retorno", urgencyLabel: "40min", href: "/recepcao/pacientes?filtro=pendencias" },
  ]);
  const q = world.calls.find((c) => c.table === "patients" && c.select === "id, full_name, created_at")!;
  assert.ok(world.hasFilter(q, "lte", "created_at", ago(15 * MIN)));
  assert.ok(world.hasFilter(q, "eq", "status", "interessado"));
  assert.ok(world.hasFilter(q, "is", "first_contact_at", null));
  const pipe = world.calls.find((c) => c.table === "registration_drafts" && c.select === "patient_id")!;
  assert.ok(world.hasFilter(pipe, "neq", "status", "rejected"), "rascunho rejeitado não conta como esteira");
});

test("falta sem motivo: mais antiga primeiro, filtros da baixa automática e paciente em array", async () => {
  const { items, world } = await run({
    autoFaltas: [
      { id: "a1", starts_at: ago(3 * HOUR), patients: patientRef("p1", "Ana") },
      { id: "a2", starts_at: ago(5 * HOUR), patients: [patientRef("p2", "Bia")] },
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["falta-auto-a2", "falta-auto-a1"]);
  assert.equal(items[0].urgencyLabel, "300min");
  assert.equal(items[0].appointmentId, "a2");
  assert.equal(items[0].patientName, "Bia");
  assert.match(String(items[0].detail), /^Sessão de .* sem check-in$/);
  assert.equal(items[0].href, "/recepcao/pacientes/p2");
  const call = world.calls.find((c) => c.table === "appointments" && (c.select ?? "").startsWith("id, starts_at"))!;
  assert.ok(world.hasFilter(call, "eq", "status", "falta_familia"));
  assert.ok(world.hasFilter(call, "eq", "auto_marked", true));
  assert.ok(world.hasFilter(call, "is", "cancel_reason", null));
});

test("pedido de remarcação: mantém a ordem do banco e carrega o id do pedido", async () => {
  const { items } = await run({
    reschedule: [
      { id: "r1", appointment_id: "ap1", message: "Posso quinta?", created_at: "2026-11-20T15:00:00.000Z", appointments: { patient_id: "p1", patients: patientRef("p1", "Ana") } },
      { id: "r2", appointment_id: "ap2", message: "Viagem", created_at: "2026-11-21T15:00:00.000Z", appointments: [{ patient_id: "p2", patients: [patientRef("p2", "Bia")] }] },
      { id: "r3", appointment_id: "ap3", message: "Sem paciente", created_at: "2026-11-22T15:00:00.000Z", appointments: null },
    ],
  });
  assert.deepEqual(items.map(core), [
    { id: "remarcacao-r1", category: "remarcacao_solicitada", patientId: "p1", patientName: "Ana", detail: "Posso quinta?", urgencyLabel: "20/11/2026", href: "/recepcao/pacientes/p1" },
    { id: "remarcacao-r2", category: "remarcacao_solicitada", patientId: "p2", patientName: "Bia", detail: "Viagem", urgencyLabel: "21/11/2026", href: "/recepcao/pacientes/p2" },
    { id: "remarcacao-r3", category: "remarcacao_solicitada", patientId: "", patientName: "—", detail: "Sem paciente", urgencyLabel: "22/11/2026", href: "/recepcao/pacientes/" },
  ]);
  assert.equal(items[0].rescheduleRequestId, "r1");
});

test("renovação solicitada: guia nova já pedida ao plano, outra clínica e vínculo ausente", async () => {
  const pi = (patient: unknown, insurers: unknown = { name: "Unimed" }) => ({ patient_id: "x", insurers, patients: patient });
  const { items, world } = await run({
    renewals: [
      { id: "n1", status: "pendente", created_at: "2026-11-20T15:00:00.000Z", authorization_id: "auth1", patient_insurance: pi(patientRef("p1", "Ana")) },
      { id: "n2", status: "solicitada_convenio", created_at: "2026-11-21T15:00:00.000Z", authorization_id: "auth2", patient_insurance: pi([patientRef("p2", "Bia")], [{ name: "Amil" }]) },
      { id: "n3", status: "pendente", created_at: "2026-11-22T15:00:00.000Z", authorization_id: null, patient_insurance: pi({ id: "p3", full_name: "Outra", clinic_id: "outra-clinica" }) },
      { id: "n4", status: "pendente", created_at: "2026-11-23T15:00:00.000Z", authorization_id: null, patient_insurance: null },
      { id: "n5", status: "pendente", created_at: "2026-11-24T15:00:00.000Z", authorization_id: null, patient_insurance: pi(patientRef("p5", "Eva"), null) },
    ],
    renewalPendingGuides: [
      { id: "nova2", previous_authorization_id: "auth2", requested_at: "2026-11-22T10:00:00.000Z", sessions_authorized: 30, valid_from: "2026-12-01", valid_to: "2027-05-31" },
      { id: "solta", previous_authorization_id: null, requested_at: null, sessions_authorized: 1, valid_from: "x", valid_to: "y" },
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["renovacao-n1", "renovacao-n2", "renovacao-n5"]);
  assert.equal(items[0].detail, "Unimed · aguardando início");
  assert.equal(items[0].renewalPending, undefined);
  assert.equal(items[0].renewalRequestId, "n1");
  assert.equal(items[1].detail, "Amil · solicitada ao plano de saúde");
  assert.deepEqual(items[1].renewalPending, {
    authorizationId: "nova2",
    requestedAt: "2026-11-22T10:00:00.000Z",
    sessionsRequested: 30,
    validFrom: "2026-12-01",
    validTo: "2027-05-31",
    insurerName: "Amil",
  });
  assert.equal(items[2].detail, "Plano de Saúde · aguardando início");
  const pendingQ = world.calls.find((c) => c.table === "authorizations" && (c.select ?? "").startsWith("id, previous_authorization_id"))!;
  assert.ok(world.hasFilter(pendingQ, "eq", "status", "pendente"));
  assert.deepEqual(pendingQ.filters.find((f) => f.method === "in")!.args, ["previous_authorization_id", ["auth1", "auth2"]]);
});

test("renovação: sem guia atual em nenhuma solicitação não consulta guias pendentes", async () => {
  const { world } = await run({
    renewals: [{ id: "n1", status: "pendente", created_at: "2026-11-20T15:00:00.000Z", authorization_id: null, patient_insurance: { patient_id: "p1", insurers: null, patients: patientRef("p1", "Ana") } }],
  });
  assert.equal(world.calls.filter((c) => c.table === "authorizations" && (c.select ?? "").startsWith("id, previous")).length, 0);
});

test("chegada não confirmada: espera de 10 min, mais antiga primeiro, nome declarado como reserva", async () => {
  const { items, world } = await run({
    checkins: [
      { id: "c2", ticket_label: "B7", created_at: ago(12 * MIN), patient_id: null, declared_first_name: "Maria", patients: null },
      { id: "c1", ticket_label: "A12", created_at: ago(30 * MIN), patient_id: "p1", declared_first_name: "Joao", patients: [{ full_name: "João Silva" }] },
    ],
  });
  assert.deepEqual(items.map(core), [
    { id: "chegada-c1", category: "chegada_nao_confirmada", patientId: "p1", patientName: "João Silva", detail: "Senha A12 · aguardando na recepção", urgencyLabel: "30min", href: "/recepcao/chegadas" },
    { id: "chegada-c2", category: "chegada_nao_confirmada", patientId: null, patientName: "Maria", detail: "Senha B7 · aguardando na recepção", urgencyLabel: "12min", href: "/recepcao/chegadas" },
  ]);
  const q = world.callsTo("checkin_requests")[0];
  assert.ok(world.hasFilter(q, "lte", "created_at", ago(10 * MIN)));
  assert.ok(world.hasFilter(q, "eq", "status", "aguardando"));
  assert.ok(world.hasFilter(q, "eq", "clinic_id", CLINIC));
});

test("itens de rascunho do WhatsApp: nome, telefone formatado, 'Número novo' e resumo de uma linha", async () => {
  const withExtraction = { patient: { full_name: "Ana Souza" } };
  const { items } = await run({
    drafts: [
      draftRow({ id: "d-nome", patients: { full_name: "Paciente Real", status: "interessado" }, patient_id: "p1", created_at: "2026-11-20T15:00:00.000Z" }),
      draftRow({ id: "d-fone", source_phone: "+5591900000001", created_at: "2026-11-21T15:00:00.000Z" }),
      draftRow({ id: "d-novo", source_phone: null, source: "portal", status: "validated", created_at: "2026-11-22T15:00:00.000Z" }),
      draftRow({
        id: "d-falhou",
        source_phone: "+5591900000009",
        status: "failed",
        extracted: withExtraction,
        registration_draft_files: [{ id: "f1", original_name: "a.pdf", mime_type: "application/pdf", detected_type: "laudo_medico", created_at: "2026-11-23T15:00:00.000Z" }],
        created_at: "2026-11-23T15:00:00.000Z",
      }),
      draftRow({ id: "d-lendo", source_phone: "+5591900000008", status: "processing", created_at: "2026-11-24T15:00:00.000Z" }),
    ],
  });
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(byId["cadastro-ia-d-nome"].patientName, "Paciente Real");
  assert.equal(byId["cadastro-ia-d-fone"].patientName, "+55 (91) 90000-0001");
  assert.equal(byId["cadastro-ia-d-novo"].patientName, "Número novo");
  assert.equal(byId["cadastro-ia-d-novo"].detail, "Portal da família · 0 arquivos · cadastro conferido");
  assert.equal(byId["cadastro-ia-d-falhou"].patientName, "Ana Souza");
  assert.equal(byId["cadastro-ia-d-falhou"].detail, "WhatsApp · 1 arquivo · 1 dado já lido · leitura automática falhou — conferir manualmente");
  assert.equal(byId["cadastro-ia-d-lendo"].detail, "WhatsApp · 0 arquivos · leitura automática em andamento");
  assert.equal(byId["cadastro-ia-d-nome"].href, "/recepcao/pre-cadastros/d-nome");
  assert.equal(byId["cadastro-ia-d-nome"].draftId, "d-nome");
  assert.equal(byId["cadastro-ia-d-nome"].urgencyLabel, "20/11/2026");
  assert.equal(byId["cadastro-ia-d-nome"].category, "cadastro_assistido_ia");
  assert.equal(byId["cadastro-ia-d-nome"].patientId, "p1");
});

const directRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  full_name: `Crianca ${id}`,
  created_at: "2026-11-15T15:00:00.000Z",
  evaluated_at: null,
  first_session_at: null,
  guardians: [{ full_name: "Mae", phone: "+5591900000100" }],
  patient_insurance: [{ is_private: false, insurers: { name: "Unimed" } }],
  ...over,
});

test("REGRA 3: paciente direto com rascunho aberto, guia ativa, 1ª avaliação marcada, particular ou já avaliado NÃO vira item de guia", async () => {
  const { items, world } = await run({
    directPatients: [
      directRow("p-ok"),
      directRow("p-rascunho"),
      directRow("p-guia"),
      directRow("p-avaliacao"),
      directRow("p-particular", { patient_insurance: [{ is_private: true, insurers: null }] }),
      directRow("p-avaliado", { evaluated_at: "2026-11-20T15:00:00.000Z" }),
      directRow("p-sessao", { first_session_at: "2026-11-21T15:00:00.000Z" }),
    ],
    openDraftPatients: ["p-rascunho"],
    activeAuthPatients: ["p-guia"],
    evalScheduledPatients: ["p-avaliacao"],
  });
  assert.deepEqual(items.map((i) => i.id), ["paciente-plano-p-ok"]);
  const evalQ = world.calls.find((c) => c.table === "appointments" && c.select === "patient_id")!;
  assert.ok(world.hasFilter(evalQ, "eq", "is_evaluation", true));
  const notFilter = evalQ.filters.find((f) => f.method === "not")!;
  assert.equal(notFilter.args[0], "status");
  assert.equal(notFilter.args[1], "in");
  assert.match(String(notFilter.args[2]), /^\(.*cancelad.*\)$/);
  const draftQ = world.calls.find((c) => c.table === "registration_drafts" && c.select === "patient_id")!;
  assert.ok(world.hasFilter(draftQ, "neq", "status", "rejected"));
  const authQ = world.calls.find((c) => c.table === "authorizations" && c.select === "patient_insurance!inner(patient_id)")!;
  assert.ok(world.hasFilter(authQ, "eq", "status", "ativa"));
});

test("REGRA 3: o mesmo paciente com rascunho aberto não aparece também como cadastro incompleto nem como interessado sem retorno", async () => {
  const { items } = await run({
    pendingPatients: [{ id: "p1", full_name: "Duplicado", status: "avaliacao", created_at: ago(6 * DAY), evaluated_at: null, first_session_at: null }],
    interessados: [{ id: "p1", full_name: "Duplicado", created_at: ago(2 * HOUR) }],
    directPatients: [directRow("p1", { full_name: "Duplicado" })],
    openDraftPatients: ["p1"],
  });
  assert.deepEqual(items, []);
});

test("paciente direto aguardando plano: plano conhecido x 'Plano a definir', link da Fila e dados do responsável", async () => {
  const { items } = await run({
    directPatients: [
      directRow("p-a", { created_at: "2026-11-10T15:00:00.000Z" }),
      directRow("p-b", { created_at: "2026-11-05T15:00:00.000Z", patient_insurance: [], guardians: [] }),
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["paciente-plano-p-b", "paciente-plano-p-a"], "mais antigo primeiro");
  const [b, a] = items;
  assert.equal(b.detail, "Plano a definir");
  assert.equal(b.urgencyLabel, "05/11/2026");
  assert.equal(b.patientStatus, "avaliacao");
  assert.equal(b.href, "/recepcao/fila?item=paciente-plano-p-b");
  assert.equal(a.detail, "Unimed · falta a guia autorizada");
  assert.deepEqual(a.directPatient, {
    patientId: "p-a",
    patientName: "Crianca p-a",
    createdAt: "2026-11-10T15:00:00.000Z",
    guardianName: "Mae",
    guardianPhone: "+5591900000100",
    planLabel: "Unimed",
    planKnown: true,
  });
  assert.equal(a.categoryLabel, "Paciente aguardando guia do plano");
});

test("paciente direto: sem pacientes não consulta guias, avaliações nem rascunhos", async () => {
  const { world } = await run({});
  assert.equal(world.calls.filter((c) => c.table === "appointments").length, 2, "só faltas automáticas e sessões sem guia");
  assert.equal(world.calls.filter((c) => c.table === "authorizations").length, 0);
});

test("cadastro incompleto não repete quem já é item da Fila de entrada (paciente direto)", async () => {
  const { items } = await run({
    pendingPatients: [{ id: "p-d", full_name: "Direto", status: "avaliacao", created_at: ago(8 * DAY), evaluated_at: null, first_session_at: null }],
    directPatients: [directRow("p-d", { full_name: "Direto" })],
  });
  assert.deepEqual(items.map((i) => i.id), ["paciente-plano-p-d"]);
});

function fullWorld(): WorldSpec {
  return {
    patientsAll: [
      { id: "g-a", full_name: "GuiaA" },
      { id: "g-b", full_name: "GuiaB" },
    ],
    patientInsurance: [
      { id: "pi-a", patient_id: "g-a", insurers: { name: "Unimed" } },
      { id: "pi-b", patient_id: "g-b", insurers: { name: "Amil" } },
    ],
    activeGuides: [
      { id: "ga", patient_insurance_id: "pi-a", procedure_code: "A", guide_number: null, sessions_used: 1, sessions_authorized: 40, valid_to: "2026-12-02" },
      { id: "gb", patient_insurance_id: "pi-b", procedure_code: "B", guide_number: null, sessions_used: 9, sessions_authorized: 10, valid_to: "2027-06-01" },
    ],
    pendingPatients: [{ id: "c-1", full_name: "Cadastro", status: "avaliacao", created_at: ago(5 * DAY + HOUR), evaluated_at: null, first_session_at: null }],
    overdueNotes: [{ appointment_id: "ap-ev", therapist_id: "t", therapist_name: "T", patient_name: "Ev", starts_at: ago(30 * HOUR) }],
    expiredDocs: [{ category: "laudo", valid_until: "2026-11-20", patients: patientRef("doc-p", "Doc") }],
    interessados: [{ id: "int-1", full_name: "Int", created_at: ago(30 * MIN) }],
    autoFaltas: [{ id: "af", starts_at: ago(4 * HOUR), patients: patientRef("f-p", "Falta") }],
    reschedule: [{ id: "rs", appointment_id: "a", message: "m", created_at: "2026-11-20T15:00:00.000Z", appointments: { patient_id: "r-p", patients: patientRef("r-p", "Remarca") } }],
    renewals: [{ id: "rn", status: "pendente", created_at: "2026-11-20T15:00:00.000Z", authorization_id: null, patient_insurance: { patient_id: "n-p", insurers: null, patients: patientRef("n-p", "Renova") } }],
    drafts: [draftRow({ id: "dr", created_at: "2026-11-20T15:00:00.000Z" })],
    directPatients: [directRow("dir-1")],
    checkins: [{ id: "ck", ticket_label: "Z1", created_at: ago(20 * MIN), patient_id: null, declared_first_name: "Zé", patients: null }],
  };
}

test("PINADO: a fila NÃO é ordenada por urgência global; sai na ordem dos blocos de categoria (chegada, a mais urgente, vem por último)", async () => {
  const { items } = await run(fullWorld());
  assert.deepEqual(
    items.map((i) => i.category),
    [
      "guia_vencendo",
      "guia_poucas_sessoes",
      "cadastro_incompleto",
      "evolucao_atrasada",
      "documento_vencido",
      "interessado_sem_retorno",
      "falta_sem_motivo",
      "remarcacao_solicitada",
      "renovacao_solicitada",
      "cadastro_assistido_ia",
      "paciente_aguardando_plano",
      "chegada_nao_confirmada",
    ],
  );
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "ids únicos");
});

test("rótulos de categoria exibidos ao operador", async () => {
  const { items } = await run(fullWorld());
  const labels = Object.fromEntries(items.map((i) => [i.category, i.categoryLabel]));
  assert.deepEqual(labels, {
    guia_vencendo: "Guia vencendo",
    guia_poucas_sessoes: "Guia com poucas sessões",
    cadastro_incompleto: "Cadastro incompleto",
    evolucao_atrasada: "Evolução pendente > 24h",
    documento_vencido: "Documento vencido",
    interessado_sem_retorno: "Interessado sem retorno > 15 min",
    falta_sem_motivo: "Falta sem motivo",
    remarcacao_solicitada: "Pedido de remarcação",
    renovacao_solicitada: "Renovação de guia solicitada",
    cadastro_assistido_ia: "Contatos do WhatsApp — dados e documentos",
    paciente_aguardando_plano: "Paciente aguardando guia do plano",
    chegada_nao_confirmada: "Chegada aguardando confirmação",
  });
});

test("prazo padrão por categoria gravado em pending_queue_assignments (minutos)", async () => {
  const { items, world } = await run({ ...fullWorld(), onDuty: { id: "u9", full_name: "Plantão" } });
  const upsert = world.callsTo("pending_queue_assignments", "upsert")[0];
  const rows = upsert.payload as { item_id: string; category: string; due_at: string; assigned_to: string; clinic_id: string; patient_id: string | null }[];
  assert.equal(rows.length, items.length);
  const minutes: Record<string, number> = {};
  for (const r of rows) minutes[r.category] = (Date.parse(r.due_at) - NOW_MS) / MIN;
  assert.deepEqual(minutes, {
    chegada_nao_confirmada: 15,
    paciente_aguardando_plano: 1440,
    interessado_sem_retorno: 60,
    falta_sem_motivo: 1440,
    cadastro_incompleto: 1440,
    evolucao_atrasada: 1440,
    remarcacao_solicitada: 1440,
    guia_vencendo: 4320,
    guia_poucas_sessoes: 4320,
    documento_vencido: 4320,
    renovacao_solicitada: 4320,
    cadastro_assistido_ia: 1440,
  });
  assert.ok(rows.every((r) => r.clinic_id === CLINIC && r.assigned_to === "u9"));
  assert.deepEqual(upsert.options, { onConflict: "clinic_id,item_id", ignoreDuplicates: true });
  assert.equal(rows.find((r) => r.item_id === "evolucao-ap-ev")!.patient_id, null);
  assert.equal(rows.find((r) => r.item_id === "remarcacao-rs")!.patient_id, "r-p");
});

const remarcacaoWorld = (extra: Partial<WorldSpec> = {}): WorldSpec => ({
  reschedule: [{ id: "r1", appointment_id: "a", message: "m", created_at: "2026-11-20T15:00:00.000Z", appointments: { patient_id: "p1", patients: patientRef("p1", "Ana") } }],
  ...extra,
});

test("dono e prazo: assignment existente só é carregado (sem plantonista, sem gravação)", async () => {
  const { items, world } = await run(
    remarcacaoWorld({
      assignments: [{ item_id: "remarcacao-r1", assigned_to: "u1", due_at: ago(HOUR), escalated_at: "2026-11-26T10:00:00.000Z", resolved_at: null, profiles: [{ full_name: "Rita" }] }],
    }),
  );
  const item = items[0];
  assert.equal(item.assignedToId, "u1");
  assert.equal(item.assignedToName, "Rita");
  assert.equal(item.dueAt, ago(HOUR));
  assert.equal(item.escalatedAt, "2026-11-26T10:00:00.000Z");
  assert.equal(item.overdue, true);
  assert.equal(world.callsTo("profiles").length, 0);
  assert.equal(world.callsTo("pending_queue_assignments", "upsert").length, 0);
  const read = world.callsTo("pending_queue_assignments")[0];
  assert.ok(world.hasFilter(read, "eq", "clinic_id", CLINIC));
  assert.deepEqual(read.filters.find((f) => f.method === "in")!.args, ["item_id", ["remarcacao-r1"]]);
});

test("dono e prazo: resolvido nunca fica atrasado; prazo exatamente agora ainda não está atrasado", async () => {
  const resolved = await run(
    remarcacaoWorld({ assignments: [{ item_id: "remarcacao-r1", assigned_to: null, due_at: ago(5 * DAY), escalated_at: null, resolved_at: ago(DAY), profiles: null }] }),
  );
  assert.equal(resolved.items[0].overdue, false);
  assert.equal(resolved.items[0].assignedToName, null);

  const boundary = await run(
    remarcacaoWorld({ assignments: [{ item_id: "remarcacao-r1", assigned_to: "u1", due_at: NOW_ISO, escalated_at: null, resolved_at: null, profiles: null }] }),
  );
  assert.equal(boundary.items[0].overdue, false);

  const late = await run(
    remarcacaoWorld({ assignments: [{ item_id: "remarcacao-r1", assigned_to: "u1", due_at: ago(1), escalated_at: null, resolved_at: null, profiles: null }] }),
  );
  assert.equal(late.items[0].overdue, true);
});

test("dono e prazo: item novo ganha o plantonista (recepção ativa mais antiga) e os campos vêm do upsert", async () => {
  const { items, world } = await run(
    remarcacaoWorld({
      onDuty: { id: "u9", full_name: "Zeca" },
      upserted: [{ item_id: "remarcacao-r1", assigned_to: "u9", due_at: ahead(1440 * MIN), escalated_at: null, resolved_at: null, profiles: { full_name: "Zeca" } }],
    }),
  );
  const duty = world.callsTo("profiles")[0];
  assert.ok(world.hasFilter(duty, "eq", "role", "recepcao"));
  assert.ok(world.hasFilter(duty, "eq", "active", true));
  assert.ok(world.hasFilter(duty, "eq", "clinic_id", CLINIC));
  assert.deepEqual(duty.filters.find((f) => f.method === "order")!.args, ["created_at", { ascending: true }]);
  assert.deepEqual(duty.filters.find((f) => f.method === "limit")!.args, [1]);
  assert.equal(duty.terminal, "maybeSingle");
  const up = world.callsTo("pending_queue_assignments", "upsert")[0];
  assert.deepEqual(up.payload, [
    { clinic_id: CLINIC, item_id: "remarcacao-r1", category: "remarcacao_solicitada", patient_id: "p1", assigned_to: "u9", due_at: ahead(1440 * MIN) },
  ]);
  assert.equal(items[0].assignedToId, "u9");
  assert.equal(items[0].assignedToName, "Zeca");
  assert.equal(items[0].overdue, false);
});

test("dono e prazo: sem plantonista grava assigned_to nulo; corrida do upsert deixa os campos sem preencher", async () => {
  const { items, world } = await run(remarcacaoWorld({ onDuty: null, upserted: [] }));
  const up = world.callsTo("pending_queue_assignments", "upsert")[0];
  assert.equal((up.payload as { assigned_to: unknown }[])[0].assigned_to, null);
  assert.equal("assignedToId" in items[0], false);
  assert.equal("overdue" in items[0], false);
});

test("dono e prazo: só os itens sem assignment entram no upsert", async () => {
  const spec = remarcacaoWorld({
    reschedule: [
      { id: "r1", appointment_id: "a", message: "m", created_at: "2026-11-20T15:00:00.000Z", appointments: { patient_id: "p1", patients: patientRef("p1", "Ana") } },
      { id: "r2", appointment_id: "b", message: "m", created_at: "2026-11-21T15:00:00.000Z", appointments: { patient_id: "p2", patients: patientRef("p2", "Bia") } },
    ],
    assignments: [{ item_id: "remarcacao-r1", assigned_to: "u1", due_at: ahead(HOUR), escalated_at: null, resolved_at: null, profiles: null }],
    onDuty: { id: "u9", full_name: "Zeca" },
  });
  const { world } = await run(spec);
  const up = world.callsTo("pending_queue_assignments", "upsert")[0];
  assert.deepEqual((up.payload as { item_id: string }[]).map((r) => r.item_id), ["remarcacao-r2"]);
});

// ---------- classificação Autorizações x Pendências ----------

type Item = Parameters<Awaited<typeof import("@/lib/reception-queue")>["isAuthorizationQueueItem"]>[0];
const mk = (over: Record<string, unknown>): Item =>
  ({ id: "x", category: "cadastro_assistido_ia", categoryLabel: "", patientId: null, patientName: "", detail: "", urgencyLabel: "", href: "", ...over }) as Item;
const draft = (over: Record<string, unknown> = {}, returned: unknown = null) =>
  ({ source: "whatsapp", patientId: null, patientStatus: null, pipeline: { returned }, ...over }) as never;

test("classificação: lead sem prontuário vive em Autorizações; com prontuário vai para Pendências; devolvido volta para Autorizações", async () => {
  const mod = await import("@/lib/reception-queue");
  const cases: { name: string; item: Item; auth: boolean; pending: boolean }[] = [
    { name: "paciente direto aguardando plano", item: mk({ category: "paciente_aguardando_plano" }), auth: true, pending: false },
    { name: "lead sem paciente", item: mk({ draft: draft() }), auth: true, pending: false },
    { name: "lead com paciente 'interessado'", item: mk({ draft: draft({ patientId: "p", patientStatus: "interessado" }) }), auth: true, pending: false },
    { name: "lead com paciente sem status", item: mk({ draft: draft({ patientId: "p", patientStatus: null }) }), auth: true, pending: false },
    { name: "lead com prontuário", item: mk({ draft: draft({ patientId: "p", patientStatus: "avaliacao" }) }), auth: false, pending: true },
    { name: "lead com prontuário devolvido pela Supervisão", item: mk({ draft: draft({ patientId: "p", patientStatus: "avaliacao" }, { at: "x", reason: "r", byName: null }) }), auth: true, pending: false },
    { name: "PINADO: contato do portal sem prontuário não está em nenhuma fila", item: mk({ draft: draft({ source: "portal" }) }), auth: false, pending: false },
    { name: "contato do portal com prontuário", item: mk({ draft: draft({ source: "portal", patientId: "p", patientStatus: "ativo" }) }), auth: false, pending: true },
    { name: "PINADO: interessado sem retorno não está em nenhuma fila", item: mk({ category: "interessado_sem_retorno" }), auth: false, pending: false },
    { name: "guia vencendo (sem rascunho)", item: mk({ category: "guia_vencendo" }), auth: false, pending: true },
  ];
  for (const c of cases) {
    assert.equal(mod.isAuthorizationQueueItem(c.item), c.auth, `${c.name}: autorizações`);
    assert.equal(mod.isPendingQueueItem(c.item), c.pending, `${c.name}: pendências`);
  }
});
