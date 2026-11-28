// Caracterização de createAppointment (app/recepcao/agenda/actions.ts): regras de Treino ABA, guia e mapeamento de erros do banco.
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, installCommonMocks, filterOf, type Call } from "./helpers/recepcao-actions-fake.ts";

let A: typeof import("@/app/recepcao/agenda/actions");
let consoleError: ReturnType<typeof mock.method>;

before(async () => {
  installCommonMocks();
  A = await import("@/app/recepcao/agenda/actions");
});
beforeEach(() => {
  resetEnv();
  consoleError = mock.method(console, "error", () => {});
});
afterEach(() => consoleError.mock.restore());
after(() => mock.reset());

const TYPE_FONO = { id: "t1", name: "Fonoaudiologia", duration_minutes: 40, aba_role: null, procedure_code: "50000470" };
const TYPE_ABA = { id: "t2", name: "Treino ABA", duration_minutes: 120, aba_role: "treino", procedure_code: null };

function form(over: Record<string, string> = {}) {
  const base: Record<string, string> = {
    patient_id: "p1",
    therapist_id: "th1",
    date: "2026-12-01", // terça-feira
    appointment_type_id: "t1",
    room_id: "r1",
    time: "09:00",
  };
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== "__omit__") f.set(k, v);
  return f;
}

const insertOf = () => env.server.calls("appointments", "insert")[0]?.payload as Record<string, unknown>;

test("campos obrigatórios ausentes: nem consulta o banco", async () => {
  for (const missing of ["patient_id", "therapist_id", "date", "appointment_type_id"]) {
    resetEnv();
    const r = await A.createAppointment(form({ [missing]: "__omit__" }));
    assert.deepEqual(r, { success: false, error: "Preencha todos os campos." }, missing);
    assert.equal(env.server.log.length, 0);
  }
  // tipo só com espaços conta como vazio
  assert.deepEqual(await A.createAppointment(form({ appointment_type_id: "   " })), { success: false, error: "Preencha todos os campos." });
});

test("tipo de atendimento inexistente", async () => {
  assert.deepEqual(await A.createAppointment(form()), { success: false, error: "Tipo de atendimento inválido." });
  assert.equal(env.server.calls("appointments").length, 0);
});

test("sessão comum: sala e horário obrigatórios; Turma só vale para Treino ABA", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  assert.deepEqual(await A.createAppointment(form({ room_id: "" })), { success: false, error: "Preencha todos os campos." });
  assert.deepEqual(await A.createAppointment(form({ time: "" })), { success: false, error: "Preencha todos os campos." });
  assert.deepEqual(await A.createAppointment(form({ aba_class_id: "c1" })), { success: false, error: "Turma só se aplica a Treino ABA." });
  assert.equal(env.server.calls("appointments").length, 0);
});

test("sessão comum feliz: horário local vira UTC, duração vem do tipo, guia do procedimento, status agendada", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  env.server.on("authorizations", "select", { data: { id: "auth-proc" } });
  const r = await A.createAppointment(form());
  assert.deepEqual(r, { success: true });
  assert.deepEqual(insertOf(), {
    patient_id: "p1",
    therapist_id: "th1",
    room_id: "r1",
    discipline: "Fonoaudiologia",
    appointment_type_id: "t1",
    modality: "individual",
    starts_at: "2026-12-01T12:00:00.000Z",
    ends_at: "2026-12-01T12:40:00.000Z",
    status: "agendada",
    authorization_id: "auth-proc",
    aba_class_id: null,
    is_provisional: false,
  });
  assert.deepEqual(env.revalidated, ["/recepcao/agenda", "/recepcao"]);
});

test("guia: busca primeiro pelo código do procedimento; se não achar, cai para qualquer guia ativa; sem nenhuma, null", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  const calls: Call[] = [];
  env.server.queue("authorizations", "select", (c) => {
    calls.push(c);
    return { data: null };
  }, (c) => {
    calls.push(c);
    return { data: { id: "qualquer" } };
  });
  await A.createAppointment(form());
  assert.equal(calls.length, 2);
  assert.deepEqual(filterOf(calls[0], "eq", "procedure_code"), ["procedure_code", "50000470"]);
  assert.equal(filterOf(calls[1], "eq", "procedure_code"), undefined);
  assert.equal(insertOf().authorization_id, "qualquer");

  resetEnv();
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  await A.createAppointment(form());
  assert.equal(insertOf().authorization_id, null);
});

test("guia: sem procedure_code no tipo usa o NOME do tipo como código", async () => {
  env.server.on("appointment_types", "select", { data: { ...TYPE_FONO, procedure_code: null } });
  await A.createAppointment(form());
  const first = env.server.calls("authorizations", "select")[0];
  assert.deepEqual(filterOf(first, "eq", "procedure_code"), ["procedure_code", "Fonoaudiologia"]);
});

test("modalidade e provisória vêm do formulário; modalidade vazia cai para individual", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  await A.createAppointment(form({ modality: "grupo", is_provisional: "on" }));
  assert.equal(insertOf().modality, "grupo");
  assert.equal(insertOf().is_provisional, true);
  resetEnv();
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  await A.createAppointment(form({ modality: "  ", is_provisional: "true" }));
  assert.equal(insertOf().modality, "individual");
  assert.equal(insertOf().is_provisional, false); // só o valor exato "on" liga a provisória
});

// ── Treino ABA ──

test("Treino ABA: exige turma; turma inexistente ou inativa é recusada", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_ABA });
  assert.deepEqual(await A.createAppointment(form()), { success: false, error: "Selecione a turma de Treino ABA." });
  assert.deepEqual(await A.createAppointment(form({ aba_class_id: "c1" })), { success: false, error: "Turma de Treino ABA inválida ou inativa." });
  env.server.on("aba_training_classes", "select", { data: { id: "c1", room_id: "r9", day_of_week: 2, start_time: "08:00:00", active: false } });
  assert.deepEqual(await A.createAppointment(form({ aba_class_id: "c1" })), { success: false, error: "Turma de Treino ABA inválida ou inativa." });
  assert.equal(env.server.calls("appointments").length, 0);
});

test("Treino ABA: data tem que cair no dia da semana da turma (mensagem cita o dia)", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_ABA });
  env.server.on("aba_training_classes", "select", { data: { id: "c1", room_id: "r9", day_of_week: 1, start_time: "08:00:00", active: true } });
  const r = await A.createAppointment(form({ aba_class_id: "c1" })); // 2026-12-01 é terça
  assert.deepEqual(r, { success: false, error: "Essa turma só acontece na segunda-feira — escolha uma data compatível." });
  assert.equal(env.server.calls("appointments").length, 0);
});

test("Treino ABA feliz: sala e horário vêm da turma (ignora o formulário), modalidade grupo, sem guia, 2h", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_ABA });
  env.server.on("aba_training_classes", "select", { data: { id: "c1", room_id: "r9", day_of_week: 2, start_time: "14:00:00", active: true } });
  const r = await A.createAppointment(form({ aba_class_id: "c1", room_id: "rX", time: "07:00", modality: "individual" }));
  assert.deepEqual(r, { success: true });
  const p = insertOf();
  assert.equal(p.room_id, "r9");
  assert.equal(p.modality, "grupo");
  assert.equal(p.authorization_id, null);
  assert.equal(p.aba_class_id, "c1");
  assert.equal(p.starts_at, "2026-12-01T17:00:00.000Z");
  assert.equal(p.ends_at, "2026-12-01T19:00:00.000Z");
  assert.equal(env.server.calls("authorizations").length, 0);
});

test("Treino ABA sem sala/horário no formulário funciona (a turma completa os dois)", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_ABA });
  env.server.on("aba_training_classes", "select", { data: { id: "c1", room_id: "r9", day_of_week: 2, start_time: "08:00:00", active: true } });
  assert.deepEqual(await A.createAppointment(form({ aba_class_id: "c1", room_id: "", time: "" })), { success: true });
});

// ── erros do banco ──

test("erros do banco são traduzidos (ABA antes de conflito de sala)", async () => {
  env.server.on("appointment_types", "select", { data: TYPE_FONO });
  const cases: [{ code?: string; message?: string }, string][] = [
    [{ message: "turma lotada hoje" }, "Turma de Treino ABA lotada nesse dia — todas as vagas da sala já estão ocupadas."],
    [{ message: "paciente já está nessa turma" }, "Este paciente já está agendado nessa turma nesse dia."],
    [{ message: "saldo ABA insuficiente" }, "Saldo das guias ABA não cobre um bloco de 2h (3 sessões)."],
    [{ message: "erro de Treino ABA qualquer" }, "Agendamento de Treino ABA inválido — confira turma, dia e horário."],
    [{ code: "23P01", message: "conflicting key" }, "Sala ou terapeuta já tem sessão nesse horário."],
    [{ code: "23P01", message: "sala lotada" }, "Turma de Treino ABA lotada nesse dia — todas as vagas da sala já estão ocupadas."],
    [{ message: "sessão exige authorization_id" }, "Paciente sem autorização ativa — registre uma guia antes de agendar."],
    [{ message: "fora da janela de disponibilidade" }, "Terapeuta fora da janela de disponibilidade cadastrada nesse horário."],
    [{ message: "outra coisa" }, "Não foi possível agendar. Tente de novo."],
    [{}, "Não foi possível agendar. Tente de novo."],
  ];
  for (const [err, expected] of cases) {
    resetEnv();
    env.server.on("appointment_types", "select", { data: TYPE_FONO });
    env.server.on("appointments", "insert", { error: err });
    assert.deepEqual(await A.createAppointment(form()), { success: false, error: expected }, JSON.stringify(err));
    assert.deepEqual(env.revalidated, []);
  }
});
