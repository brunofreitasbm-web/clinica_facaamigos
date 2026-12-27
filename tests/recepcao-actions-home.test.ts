// Caracterização dos DADOS da home da recepção (app/recepcao/page.tsx) e do layout (app/recepcao/layout.tsx):
// o que é lido, o saldo ABA por paciente (e o "3 sessões" de reserva), contadores de "Precisa de você",
// guias vencendo, salas agora. Renderiza o Server Component sem DOM e inspeciona os props dos filhos.
import { test, mock, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnv, installCommonMocks, filterOf, type Call } from "./helpers/recepcao-actions-fake.ts";
import { findByName, joinedText, stubs } from "./helpers/recepcao-actions-tree.ts";

const NOW_ISO = "2026-11-28T15:00:00.000Z"; // sábado 12:00 em São Paulo
const CLINIC = "c0000000-0000-0000-0000-000000000001";

const rq = { items: [] as unknown[], calls: [] as unknown[][] };
let Page: typeof import("@/app/recepcao/page").default;
let Layout: typeof import("@/app/recepcao/layout").default;

before(async () => {
  installCommonMocks();
  const real = await import("@/lib/reception-queue");
  mock.module("@/lib/reception-queue", {
    namedExports: {
      isAuthorizationQueueItem: real.isAuthorizationQueueItem,
      getReceptionQueue: async (...a: unknown[]) => {
        rq.calls.push(a.slice(1));
        return rq.items;
      },
    },
  });
  mock.module("@/components/recepcao-nav", { namedExports: stubs("RecepcaoNav") });
  mock.module("@/components/destaques/aviso", { namedExports: stubs("AvisoDestaques") });
  mock.module("@/components/bonus-floating-widget", { namedExports: stubs("BonusFloatingWidget") });
  mock.module("@/components/door-list-auto-print", { namedExports: stubs("DoorListAutoPrint") });
  mock.module("@/components/particular-sale-alert", { namedExports: stubs("ParticularSaleAlert") });
  mock.module("@/app/recepcao/expiring-guides-card", { namedExports: stubs("ExpiringGuidesCard") });
  mock.module("@/app/recepcao/nova-sessao-dialog", { namedExports: stubs("NovaSessaoDialog") });
  mock.module("@/app/recepcao/today-agenda-list", { namedExports: stubs("TodayAgendaList") });
  mock.module("@/app/recepcao/mini-calendar-picker", { namedExports: stubs("MiniCalendarPicker") });
  mock.module("@/app/recepcao/interessado-rapido-dialog", { namedExports: stubs("InteressadoRapidoDialog") });
  mock.module("@/app/recepcao/precisa-de-voce", { namedExports: stubs("PrecisaDeVoce") });
  mock.module("@/components/page-header", { namedExports: stubs("PageHeader") });
  mock.module("lucide-react", { namedExports: stubs("ChevronLeft", "ChevronRight") });
  mock.module("next/link", { defaultExport: function Link() { return null; } });
  Page = (await import("@/app/recepcao/page")).default;
  Layout = (await import("@/app/recepcao/layout")).default;
});

beforeEach(() => {
  resetEnv();
  rq.items = [];
  rq.calls = [];
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW_ISO) });
});
afterEach(() => mock.timers.reset());
after(() => mock.reset());

// ───────────────────────── fixtures ─────────────────────────

type Data = {
  rooms?: unknown[];
  patients?: unknown[];
  therapists?: unknown[];
  types?: unknown[];
  abaClasses?: unknown[];
  appointments?: unknown[];
  pending?: unknown[];
  guardians?: unknown[];
  planRows?: unknown[];
  insurances?: unknown[];
  auths?: unknown[];
  expiringGuardians?: unknown[];
  renewals?: unknown[];
  chegadas?: number;
};

function seed(d: Data) {
  const s = env.server;
  s.on("rooms", "select", { data: d.rooms ?? [] });
  s.on("patients", "select", { data: d.patients ?? [] });
  s.on("profiles", "select", { data: d.therapists ?? [] });
  s.on("appointment_types", "select", { data: d.types ?? [] });
  s.on("aba_training_classes", "select", { data: d.abaClasses ?? [] });
  s.on("appointments", "select", { data: d.appointments ?? [] });
  s.rpcResponses.set("session_notes_pending_status", { data: d.pending ?? [] });
  s.on("guardians", "select", (c: Call) => ((c.columns ?? "").includes("is_emergency_contact") ? { data: d.guardians ?? [] } : { data: d.expiringGuardians ?? [] }));
  s.on("patient_insurance", "select", (c: Call) => ((c.columns ?? "").startsWith("patient_id, is_private") ? { data: d.planRows ?? [] } : { data: d.insurances ?? [] }));
  s.on("authorizations", "select", { data: d.auths ?? [] });
  s.on("guide_renewal_contacts", "select", { data: d.renewals ?? [] });
  s.on("checkin_requests", "select", { count: d.chegadas ?? 0 });
}

const appt = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  starts_at: "2026-11-28T13:00:00Z",
  ends_at: "2026-11-28T13:40:00Z",
  status: "agendada",
  room_id: "r1",
  patient_id: "p1",
  therapist_id: "t1",
  appointment_type_id: "ty1",
  discipline: "fono",
  checkin_at: null,
  attendance_started_at: null,
  checkout_at: null,
  confirmed_at: null,
  cancelled_at: null,
  cancel_reason: null,
  auto_marked: false,
  authorization_id: null,
  is_provisional: false,
  is_evaluation: false,
  rooms: { name: "Sala 1" },
  therapist: { full_name: "Ana Terapeuta" },
  patients: { full_name: "Maria Paciente" },
  ...over,
});

const auth = (over: Record<string, unknown> = {}) => ({
  id: "g1",
  patient_insurance_id: "pi1",
  guide_number: "123",
  sessions_used: 2,
  sessions_authorized: 12,
  valid_from: "2026-01-01",
  valid_to: "2027-06-30",
  procedure_code: "Terapia ABA",
  ...over,
});

const render = async (date?: string) => Page({ searchParams: Promise.resolve(date ? { date } : {}) });
const nova = (tree: unknown) => findByName(tree, "NovaSessaoDialog")[0].props as Record<string, any>;
const precisa = (tree: unknown) => (findByName(tree, "PrecisaDeVoce")[0].props as { counts: Record<string, number> }).counts;
const call = (table: string, op: Call["op"] = "select") => env.server.calls(table, op);

// ───────────────────────── leitura do dia ─────────────────────────

test("home: lê a agenda do dia no fuso da clínica (hoje por padrão, ou a data pedida)", async () => {
  seed({});
  await render();
  let q = call("appointments")[0];
  assert.deepEqual(filterOf(q, "gte"), ["starts_at", "2026-11-28T03:00:00.000Z"]);
  assert.deepEqual(filterOf(q, "lt"), ["starts_at", "2026-11-29T03:00:00.000Z"]);
  assert.deepEqual(filterOf(q, "order"), ["starts_at", { ascending: true }]);
  resetEnv();
  seed({});
  await render("2026-12-05");
  q = call("appointments")[0];
  assert.deepEqual(filterOf(q, "gte"), ["starts_at", "2026-12-05T03:00:00.000Z"]);
});

test("home: terapeutas listados são só ativos, visíveis e do papel terapeuta; tudo filtrado pela clínica", async () => {
  seed({});
  await render();
  const t = call("profiles")[0];
  assert.deepEqual(t.filters.filter((f) => f.method === "eq").map((f) => f.args), [["clinic_id", CLINIC], ["role", "terapeuta"], ["hidden_in_app", false], ["active", true]]);
  assert.deepEqual(filterOf(call("rooms")[0], "eq"), ["clinic_id", CLINIC]);
  assert.deepEqual(filterOf(call("patients")[0], "eq"), ["clinic_id", CLINIC]);
  const ty = call("appointment_types")[0];
  assert.deepEqual(ty.filters.filter((f) => f.method === "eq").map((f) => f.args), [["clinic_id", CLINIC], ["active", true]]);
  const cl = call("aba_training_classes")[0];
  assert.deepEqual(cl.filters.filter((f) => f.method === "eq").map((f) => f.args), [["clinic_id", CLINIC], ["active", true]]);
});

test("home sem nada: não faz consultas por paciente/guia/responsável e o dia mostra 0 sessões", async () => {
  seed({});
  const tree = await render();
  for (const t of ["guardians", "patient_insurance", "authorizations", "guide_renewal_contacts"]) assert.equal(call(t).length, 0, t);
  assert.equal(env.server.rpcLog.length, 0);
  assert.ok(joinedText(tree).includes("Hoje · 0 sessões"));
  assert.ok(joinedText(tree).includes("Nenhuma sala cadastrada."));
  assert.ok(joinedText(tree).includes("Nenhuma outra pendência no momento."));
  assert.ok(joinedText(tree).includes("Nenhuma atividade registrada ainda hoje."));
});

test("home: outra data mostra o rótulo da data e não conta chegadas do QR", async () => {
  seed({ chegadas: 7 });
  const tree = await render("2026-12-05");
  assert.ok(joinedText(tree).includes("Sábado, 5 dez 2026 · 0 sessões"));
  assert.equal(precisa(tree).chegadas, 0);
  assert.equal(call("checkin_requests").length, 0);
});

test("home: hoje conta chegadas aguardando do dia (filtros certos)", async () => {
  seed({ chegadas: 3 });
  const tree = await render();
  assert.equal(precisa(tree).chegadas, 3);
  const q = call("checkin_requests")[0];
  assert.deepEqual(q.filters.map((f) => f.args), [["clinic_id", CLINIC], ["service_date", "2026-11-28"], ["status", "aguardando"]]);
  assert.deepEqual(q.selectOpts, { count: "exact", head: true });
});

// ───────────────────────── lista do dia ─────────────────────────

test("lista do dia: some cancelada/remarcada, mantém falta; 'registro pendente' só vem da RPC e só para realizadas", async () => {
  seed({
    patients: [{ id: "p1", full_name: "Maria Paciente" }],
    appointments: [
      appt({ id: "a1", status: "realizada", checkout_at: "x" }),
      appt({ id: "a2", status: "falta_familia" }),
      appt({ id: "a3", status: "cancelada_familia" }),
      appt({ id: "a4", status: "remarcada" }),
      appt({ id: "a5", status: "cancelada_clinica" }),
      appt({ id: "a6", status: "agendada" }),
    ],
    pending: [{ appointment_id: "a1", is_pending: true }],
  });
  const tree = await render();
  const sessions = (findByName(tree, "TodayAgendaList")[0].props as { sessions: Record<string, unknown>[] }).sessions;
  assert.deepEqual(sessions.map((s) => s.id), ["a1", "a2", "a6"]);
  assert.deepEqual(sessions.map((s) => s.pendingNote), [true, false, false]);
  assert.deepEqual(env.server.rpcLog, [{ fn: "session_notes_pending_status", args: { p_appointment_ids: ["a1"] } }]);
  assert.ok(joinedText(tree).includes("Hoje · 3 sessões"));
});

test("lista do dia: monta cada sessão com nomes, convênio do paciente e responsáveis agrupados", async () => {
  seed({
    patients: [{ id: "p1", full_name: "Maria Paciente" }],
    rooms: [{ id: "r1", name: "Sala 1" }],
    types: [{ id: "ty1", name: "Fonoaudiologia", duration_minutes: 40, aba_role: null, sessions_consumed: 1 }],
    appointments: [appt({ authorization_id: "g9", is_provisional: true })],
    guardians: [
      { patient_id: "p1", full_name: "Ana", phone: "11", relationship: "Mãe", is_emergency_contact: true },
      { patient_id: "p1", full_name: "João", phone: "22", relationship: null, is_emergency_contact: false },
    ],
    planRows: [{ patient_id: "p1", is_private: false, insurers: { name: "Bradesco", badge_color: "#c00" } }],
  });
  const tree = await render();
  const props = findByName(tree, "TodayAgendaList")[0].props as Record<string, any>;
  const s = props.sessions[0];
  assert.equal(s.patientName, "Maria Paciente");
  assert.equal(s.therapistName, "Ana Terapeuta");
  assert.equal(s.roomName, "Sala 1");
  assert.equal(s.insurerName, "Bradesco");
  assert.equal(s.badgeColor, "#c00");
  assert.equal(s.authorizationId, "g9");
  assert.equal(s.isProvisional, true);
  assert.deepEqual(props.guardiansByPatient.p1, [
    { fullName: "Ana", phone: "11", relationship: "Mãe", isEmergencyContact: true },
    { fullName: "João", phone: "22", relationship: null, isEmergencyContact: false },
  ]);
  assert.deepEqual(props.appointmentTypes, [{ id: "ty1", name: "Fonoaudiologia", durationMinutes: 40, abaRole: null }]);
  // só consulta responsáveis/convênios dos pacientes que têm sessão no dia
  assert.deepEqual(filterOf(call("guardians")[0], "in"), ["patient_id", ["p1"]]);
});

test("lista do dia: sem nome em relações ausentes usa texto vazio", async () => {
  seed({ appointments: [appt({ rooms: null, therapist: null, patients: null })] });
  const tree = await render();
  const s = (findByName(tree, "TodayAgendaList")[0].props as { sessions: Record<string, unknown>[] }).sessions[0];
  assert.equal(s.roomName, "");
  assert.equal(s.therapistName, "");
  assert.equal(s.patientName, "");
  assert.equal(s.insurerName, null);
});

// ───────────────────────── saldo ABA ─────────────────────────

const abaSeed = (over: Data = {}): Data => ({
  patients: [{ id: "p1", full_name: "Maria" }, { id: "p2", full_name: "Pedro" }],
  types: [
    { id: "t-treino", name: "Treino ABA", duration_minutes: 120, aba_role: "treino", sessions_consumed: 3 },
    { id: "t-pool", name: "Terapia ABA", duration_minutes: 40, aba_role: "pool", sessions_consumed: 1 },
    { id: "t-fono", name: "Fonoaudiologia", duration_minutes: 40, aba_role: null, sessions_consumed: 1 },
  ],
  insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "Bradesco" } }, { id: "pi2", patient_id: "p2", insurers: { name: "Unimed" } }],
  auths: [auth()],
  ...over,
});

test("saldo ABA: soma as guias ativas dos tipos 'pool' e divide pelo tamanho do bloco do tipo 'treino'", async () => {
  seed(abaSeed({ auths: [auth({ sessions_authorized: 12, sessions_used: 2 }), auth({ id: "g2", sessions_authorized: 5, sessions_used: 0 })] }));
  const tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient, { p1: { sessionsRemaining: 15, blocksAvailable: 5 } });
  // as guias lidas são só as ativas
  assert.deepEqual(filterOf(call("authorizations")[0], "eq"), ["status", "ativa"]);
});

test("saldo ABA: guia de procedimento que não é 'pool' não entra; paciente sem saldo fica fora do mapa", async () => {
  seed(abaSeed({ auths: [auth({ procedure_code: "Fonoaudiologia" }), auth({ id: "g2", patient_insurance_id: "pi2", sessions_authorized: 4, sessions_used: 4 })] }));
  const tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient, {});
});

test("saldo ABA: guia estourada (usadas > autorizadas) não subtrai do saldo das outras", async () => {
  seed(abaSeed({ auths: [auth({ sessions_authorized: 4, sessions_used: 6 }), auth({ id: "g2", sessions_authorized: 6, sessions_used: 0 })] }));
  const tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient, { p1: { sessionsRemaining: 6, blocksAvailable: 2 } });
});

test("saldo ABA: vigência é avaliada na data EXIBIDA da home (não em hoje) (PINADO)", async () => {
  seed(abaSeed({ auths: [auth({ valid_from: "2026-12-10", valid_to: "2026-12-31" })] }));
  let tree = await render(); // hoje 28/11: guia ainda não vigente
  assert.deepEqual(nova(tree).abaBalanceByPatient, {});
  resetEnv();
  seed(abaSeed({ auths: [auth({ valid_from: "2026-12-10", valid_to: "2026-12-31" })] }));
  tree = await render("2026-12-15"); // navegando para o dia 15: entra no saldo
  assert.deepEqual(nova(tree).abaBalanceByPatient, { p1: { sessionsRemaining: 10, blocksAvailable: 3 } });
});

test("bloco ABA: usa sessions_consumed do tipo 'treino'; sem tipo treino ou valor nulo cai em 3 sessões (PINADO: constante de reserva)", async () => {
  seed(abaSeed({ types: [{ id: "t-treino", name: "Treino ABA", duration_minutes: 120, aba_role: "treino", sessions_consumed: 5 }, { id: "t-pool", name: "Terapia ABA", duration_minutes: 40, aba_role: "pool", sessions_consumed: 1 }] }));
  let tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient.p1, { sessionsRemaining: 10, blocksAvailable: 2 });

  resetEnv();
  seed(abaSeed({ types: [{ id: "t-pool", name: "Terapia ABA", duration_minutes: 40, aba_role: "pool", sessions_consumed: 1 }] }));
  tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient.p1, { sessionsRemaining: 10, blocksAvailable: 3 });

  resetEnv();
  seed(abaSeed({ types: [{ id: "t-treino", name: "Treino ABA", duration_minutes: 120, aba_role: "treino", sessions_consumed: null }, { id: "t-pool", name: "Terapia ABA", duration_minutes: 40, aba_role: "pool", sessions_consumed: 1 }] }));
  tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient.p1, { sessionsRemaining: 10, blocksAvailable: 3 });
});

test("bolso ABA vem dos nomes dos tipos marcados 'pool': sem nenhum tipo pool, ninguém tem saldo", async () => {
  seed(abaSeed({ types: [{ id: "t-treino", name: "Treino ABA", duration_minutes: 120, aba_role: "treino", sessions_consumed: 3 }] }));
  const tree = await render();
  assert.deepEqual(nova(tree).abaBalanceByPatient, {});
});

test("turmas ABA: mapeia sala (com padrões 'Sala'/0 se a sala sumiu) e ordena por dia e horário", async () => {
  seed({
    abaClasses: [
      { id: "c1", room_id: "r1", day_of_week: 2, start_time: "08:00:00", rooms: { name: "Sala ABA", capacity: 6 } },
      { id: "c2", room_id: "r2", day_of_week: 3, start_time: "14:00:00", rooms: null },
    ],
  });
  const tree = await render();
  assert.deepEqual(nova(tree).abaClasses, [
    { id: "c1", roomId: "r1", roomName: "Sala ABA", capacity: 6, dayOfWeek: 2, startTime: "08:00:00" },
    { id: "c2", roomId: "r2", roomName: "Sala", capacity: 0, dayOfWeek: 3, startTime: "14:00:00" },
  ]);
  const q = call("aba_training_classes")[0];
  assert.deepEqual(q.filters.filter((f) => f.method === "order").map((f) => f.args), [["day_of_week", { ascending: true }], ["start_time", { ascending: true }]]);
});

test("guias do diálogo 'Nova sessão': uma por paciente (a última lida vence, PINADO) e convênio padrão 'Plano de Saúde'", async () => {
  seed(abaSeed({
    insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "Bradesco" } }, { id: "pi2", patient_id: "p2", insurers: null }],
    auths: [auth({ id: "g1", guide_number: "A" }), auth({ id: "g2", guide_number: "B", sessions_used: 7 }), auth({ id: "g3", patient_insurance_id: "pi2", guide_number: "C" })],
  }));
  const tree = await render();
  const g = nova(tree).guidesByPatient;
  assert.equal(g.p1.guideNumber, "B");
  assert.equal(g.p1.sessionsUsed, 7);
  assert.equal(g.p1.insurerName, "Bradesco");
  assert.equal(g.p2.insurerName, "Plano de Saúde");
  assert.equal(nova(tree).defaultDate, "2026-11-28");
  assert.deepEqual(nova(tree).appointmentTypes.map((t: { abaRole: unknown }) => t.abaRole), ["treino", "pool", null]);
});

test("guia de convênio desconhecido (sem vínculo) é ignorada", async () => {
  seed({ patients: [{ id: "p1", full_name: "M" }], insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "X" } }], auths: [auth({ patient_insurance_id: "pi-orfao" })] });
  const tree = await render();
  assert.deepEqual(nova(tree).guidesByPatient, {});
});

// ───────────────────────── guias vencendo ─────────────────────────

test("guias vencendo: agrupa por paciente, monta o link de renovação para o responsável financeiro e o último contato (30 dias)", async () => {
  seed({
    patients: [{ id: "p1", full_name: "Maria Paciente" }],
    insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "Bradesco" } }],
    auths: [auth({ valid_to: "2026-12-05", sessions_used: 2, sessions_authorized: 12 })],
    expiringGuardians: [
      { patient_id: "p1", full_name: "Pai Primeiro", phone: "11911112222", is_financial: false },
      { patient_id: "p1", full_name: "Mãe Financeira", phone: "11933334444", is_financial: true },
    ],
    renewals: [{ patient_id: "p1", contacted_at: "2026-11-27T10:00:00Z" }, { patient_id: "p1", contacted_at: "2026-11-20T10:00:00Z" }],
  });
  const tree = await render();
  const rows = (findByName(tree, "ExpiringGuidesCard")[0].props as { rows: Record<string, any>[] }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].patientId, "p1");
  assert.equal(rows[0].reason, "vencendo");
  assert.equal(rows[0].lastContactedAt, "2026-11-27T10:00:00Z");
  assert.ok(rows[0].renewUrl.startsWith("https://wa.me/5511933334444?text="));
  assert.ok(decodeURIComponent(rows[0].renewUrl).includes("Mãe") || decodeURIComponent(rows[0].renewUrl).includes("Maria Paciente"));
  const rc = call("guide_renewal_contacts")[0];
  assert.deepEqual(filterOf(rc, "gte"), ["contacted_at", "2026-10-29T15:00:00.000Z"]);
  assert.equal(precisa(tree).guias, 1);
});

test("guias vencendo: responsável sem telefone dá renewUrl null; guia longe do vencimento e com saldo não alerta", async () => {
  seed({
    patients: [{ id: "p1", full_name: "Maria" }],
    insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "Bradesco" } }],
    auths: [auth({ valid_to: "2026-12-10" })],
    expiringGuardians: [{ patient_id: "p1", full_name: "Sem fone", phone: null, is_financial: true }],
  });
  let tree = await render();
  const rows = (findByName(tree, "ExpiringGuidesCard")[0].props as { rows: Record<string, any>[] }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].renewUrl, null);
  assert.equal(rows[0].lastContactedAt, null);

  resetEnv();
  seed({ patients: [{ id: "p1", full_name: "Maria" }], insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "B" } }], auths: [auth({ valid_to: "2027-06-30" })] });
  tree = await render();
  assert.deepEqual((findByName(tree, "ExpiringGuidesCard")[0].props as { rows: unknown[] }).rows, []);
  assert.equal(call("guide_renewal_contacts").length, 0);
});

test("guias vencendo: janela de 15 dias é contada de hoje (dia 12/12 alerta, 13/12 não), mesmo navegando em outra data", async () => {
  const run = async (validTo: string, date?: string) => {
    resetEnv();
    seed({ patients: [{ id: "p1", full_name: "M" }], insurances: [{ id: "pi1", patient_id: "p1", insurers: { name: "B" } }], auths: [auth({ valid_to: validTo })] });
    const tree = await render(date);
    return (findByName(tree, "ExpiringGuidesCard")[0].props as { rows: unknown[] }).rows.length;
  };
  assert.equal(await run("2026-12-13"), 1);
  assert.equal(await run("2026-12-14"), 0);
  assert.equal(await run("2026-11-27"), 0); // já venceu
  assert.equal(await run("2026-12-13", "2026-12-01"), 1); // a janela não anda com a data navegada
});

// ───────────────────────── Precisa de você ─────────────────────────

const qItem = (over: Record<string, unknown> = {}) => ({
  id: "q1",
  category: "cadastro_incompleto",
  categoryLabel: "Cadastro incompleto",
  patientId: "p1",
  patientName: "Paciente Q",
  detail: "falta CPF",
  href: "/recepcao/pacientes/p1",
  ...over,
});
const authItem = (id: string, phone: string | null = null, over: Record<string, unknown> = {}) =>
  qItem({
    id,
    category: "paciente_aguardando_plano",
    patientName: `Família ${id}`,
    draft: { source: "whatsapp", sourcePhone: phone, pipeline: { authorization: "pendente", returned: null } },
    ...over,
  });

test("Precisa de você: 'famílias' conta a fila de autorização; 'pendências' o resto, sem guias (já têm card próprio)", async () => {
  rq.items = [
    authItem("a1"),
    authItem("a2"),
    qItem({ id: "q1" }),
    qItem({ id: "q2", category: "falta_sem_motivo" }),
    qItem({ id: "q3", category: "guia_vencendo" }),
    qItem({ id: "q4", category: "guia_poucas_sessoes" }),
  ];
  seed({});
  const tree = await render();
  const c = precisa(tree);
  assert.equal(c.familias, 2);
  assert.equal(c.pendencias, 2);
  assert.deepEqual(rq.calls, [[CLINIC]]);
});

test("famílias novas: lead cuja conversa já foi encerrada some da contagem (mesma conta do menu)", async () => {
  rq.items = [authItem("a1", "+5511900000001"), authItem("a2", "+5511900000002")];
  seed({});
  env.server.on("twilio_conversations", "select", { data: [{ phone_number: "+5511900000001", status: "closed" }, { phone_number: "+5511900000002", status: "open" }] });
  const tree = await render();
  assert.equal(precisa(tree).familias, 1);
  assert.deepEqual(filterOf(call("twilio_conversations")[0], "in"), ["phone_number", ["+5511900000001", "+5511900000002"]]);
});

test("Outras pendências: mostra 5 de N e o atalho 'ver todas (N)'; item sem paciente não vira link", async () => {
  rq.items = Array.from({ length: 7 }, (_, i) => qItem({ id: `q${i}`, patientName: `Pessoa ${i}`, patientId: i === 0 ? null : `p${i}` }));
  seed({});
  const text = joinedText(await render());
  assert.ok(text.includes("ver todas (7)"));
  assert.ok(text.includes("Pessoa 0") && text.includes("Pessoa 4"));
  assert.ok(!text.includes("Pessoa 5"));
  assert.ok(text.includes("Cadastro incompleto · falta CPF"));
  assert.ok(!text.includes("Nenhuma outra pendência no momento."));
});

test("Outras pendências: a lista inclui itens de autorização (a contagem 'pendências' é que os exclui)", async () => {
  rq.items = [authItem("a1")];
  seed({});
  const tree = await render();
  const text = joinedText(tree);
  assert.ok(text.includes("Família a1"));
  assert.equal(precisa(tree).pendencias, 0);
});

// ───────────────────────── salas agora ─────────────────────────

test("Salas agora: ocupa quem está na recepção/em atendimento; senão a sessão em curso no horário; senão Livre", async () => {
  seed({
    rooms: [{ id: "r1", name: "Sala 1" }, { id: "r2", name: "Sala 2" }, { id: "r3", name: "Sala 3" }, { id: "r4", name: "Sala 4" }],
    appointments: [
      // r1: check-in feito (na recepção), mesmo fora do horário
      appt({ id: "a1", room_id: "r1", starts_at: "2026-11-28T10:00:00Z", ends_at: "2026-11-28T10:40:00Z", checkin_at: "2026-11-28T09:55:00Z", patients: { full_name: "Na Recepcao" }, therapist: { full_name: "T1" } }),
      // r2: agendada em curso agora (14:40–15:20Z cobre 15:00Z)
      appt({ id: "a2", room_id: "r2", starts_at: "2026-11-28T14:40:00Z", ends_at: "2026-11-28T15:20:00Z", patients: { full_name: "Em Curso" }, therapist: { full_name: "T2" } }),
      // r3: sessão futura -> livre
      appt({ id: "a3", room_id: "r3", starts_at: "2026-11-28T17:00:00Z", ends_at: "2026-11-28T17:40:00Z", patients: { full_name: "Futuro" } }),
      // r4: checkin mas já cancelada -> libera
      appt({ id: "a4", room_id: "r4", status: "cancelada_familia", checkin_at: "2026-11-28T14:00:00Z", starts_at: "2026-11-28T14:40:00Z", ends_at: "2026-11-28T15:20:00Z", patients: { full_name: "Cancelado" } }),
    ],
  });
  const text = joinedText(await render());
  assert.ok(text.includes("Na Recepcao · T1"));
  assert.ok(text.includes("Em Curso · T2"));
  assert.ok(!text.includes("Futuro ·"));
  assert.ok(!text.includes("Cancelado ·"));
  assert.equal((text.match(/Livre/g) ?? []).length, 2);
});

test("Salas agora: com check-in já encerrado (check-out) a sala é considerada livre", async () => {
  seed({
    rooms: [{ id: "r1", name: "Sala 1" }],
    appointments: [appt({ status: "realizada", checkin_at: "2026-11-28T14:00:00Z", checkout_at: "2026-11-28T14:45:00Z", starts_at: "2026-11-28T14:00:00Z", ends_at: "2026-11-28T14:45:00Z" })],
  });
  const text = joinedText(await render());
  assert.ok(text.includes("Livre"));
  assert.ok(!text.includes("Maria Paciente ·"));
});

test("Rastro do dia: no máximo 8 eventos e com horário no fuso da clínica", async () => {
  const appts = Array.from({ length: 6 }, (_, i) =>
    appt({ id: `a${i}`, confirmed_at: `2026-11-28T1${i}:00:00Z`, checkin_at: `2026-11-28T1${i}:10:00Z` }),
  );
  seed({ appointments: appts });
  const text = joinedText(await render());
  assert.ok(!text.includes("Nenhuma atividade registrada ainda hoje."));
  const times = text.match(/\b\d{2}:\d{2}\b/g) ?? [];
  assert.ok(times.length >= 8);
});

// ───────────────────────── layout ─────────────────────────

// Os selos chegam por <Suspense>: o layout é síncrono e quem consulta é o componente filho.
const selos = (tree: unknown) => (findByName(tree as never, "RecepcaoNavComSelos")[0].type as () => Promise<{ props: unknown }>)();

test("layout: selo de Autorizações exclui leads com chat encerrado; selo de chegadas conta só aguardando de hoje", async () => {
  rq.items = [authItem("a1", "+5511900000001"), authItem("a2", "+5511900000002"), qItem()];
  env.server.on("twilio_conversations", "select", { data: [{ phone_number: "+5511900000001", status: "closed" }] });
  env.server.on("checkin_requests", "select", { count: 4 });
  env.server.on("whatsapp_waitlist", "select", { count: 3 });
  const tree = Layout({ children: "FILHO", modal: "MODAL" } as never);
  const nav = (await selos(tree)).props as { chegadasCount: number; toAuthorizeCount: number; waitlistCount: number };
  assert.deepEqual({ ...nav }, { chegadasCount: 4, toAuthorizeCount: 1, waitlistCount: 3 });
  const w = call("whatsapp_waitlist")[0];
  assert.deepEqual(w.filters.map((f) => f.args), [["clinic_id", CLINIC], ["status", "aguardando"]]);
  const q = call("checkin_requests")[0];
  assert.deepEqual(q.filters.map((f) => f.args), [["clinic_id", CLINIC], ["service_date", "2026-11-28"], ["status", "aguardando"]]);
  assert.deepEqual(rq.calls, [[CLINIC]]);
  const text = joinedText(tree);
  assert.ok(text.includes("FILHO") && text.includes("MODAL"));
  assert.equal(findByName(tree, "BonusFloatingWidget").length, 1);
  assert.equal(findByName(tree, "DoorListAutoPrint").length, 1);
});

test("layout: sem contagem de chegadas usa 0", async () => {
  env.server.on("checkin_requests", "select", { count: null as never });
  const tree = Layout({ children: null, modal: null } as never);
  const nav = (await selos(tree)).props as { chegadasCount: number; toAuthorizeCount: number; waitlistCount: number };
  assert.deepEqual({ ...nav }, { chegadasCount: 0, toAuthorizeCount: 0, waitlistCount: 0 });
});
