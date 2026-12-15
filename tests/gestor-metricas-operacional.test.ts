process.env.TZ = "UTC";

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, filterVal, hasFilter, type Rule } from "./helpers/gestor-metricas-supabase.ts";

// Testes de caracterização de app/gestor/inteligencia/operacional/data.ts
// (getDashboardMetrics: cards do topo, volume diário, ocupação de sala com 8h/dia, SLA de evolução 24h, NPS).

const NOW = "2026-11-18T15:00:00.000Z"; // quarta-feira

function freeze(iso = NOW) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
}

afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

type MonthAppt = { id: string; status: string; room_id: string; therapist_id: string; starts_at: string; ends_at: string };
type Scenario = {
  patientRows?: { id: string; status: string; evaluated_at: string | null }[];
  devolutivas?: { patient_id: string }[];
  contracts?: { profile_id: string }[];
  month?: MonthAppt[];
  rooms?: { id: string; name: string }[];
  week?: { starts_at: string }[];
  recent?: { id: string; therapist_id: string; ends_at: string }[];
  therapists?: { id: string; full_name: string }[];
  notes?: { appointment_id: string; created_at_server: string }[];
  surveys?: { nps_score: number | null }[];
};

const isMonth = (s: string | null) => !!s && s.includes("room_id, therapist_id");
const isWeek = (s: string | null) => s === "starts_at, patients!inner(clinic_id)";
const isRecent = (s: string | null) => s === "id, therapist_id, ends_at, patients!inner(clinic_id)";

async function run(s: Scenario, now = NOW) {
  freeze(now);
  const { getDashboardMetrics } = await import("@/app/gestor/inteligencia/operacional/data");
  const rules: Rule[] = [
    { table: "patients", result: { data: s.patientRows ?? [] } },
    { table: "meetings", result: { data: s.devolutivas ?? [] } },
    { table: "therapist_contracts", result: { data: s.contracts ?? [] } },
    { table: "appointments", when: (c) => isMonth(c.select), result: { data: s.month ?? [] } },
    { table: "appointments", when: (c) => isWeek(c.select), result: { data: s.week ?? [] } },
    { table: "appointments", when: (c) => isRecent(c.select), result: { data: s.recent ?? [] } },
    { table: "rooms", result: { data: s.rooms ?? [] } },
    { table: "profiles", result: { data: s.therapists ?? [] } },
    { table: "session_notes", result: { data: s.notes ?? [] } },
    { table: "survey_responses", result: { data: s.surveys ?? [] } },
  ];
  const fake = createFakeSupabase(rules);
  const metrics = await getDashboardMetrics(fake.supabase, "clinic-1");
  return { metrics, calls: fake.calls };
}

const appt = (id: string, status: string, room: string, startsAt: string, hours = 1, therapist = "t1"): MonthAppt => {
  const end = new Date(Date.parse(startsAt) + hours * 3_600_000).toISOString();
  return { id, status, room_id: room, therapist_id: therapist, starts_at: startsAt, ends_at: end };
};

describe("getDashboardMetrics: consultas e cards do topo", () => {
  it("etapas dos pacientes: devolutiva > anamnese > aguardando autorização; inativos e autorizados sem anamnese ficam fora", async () => {
    const { metrics, calls } = await run({
      patientRows: [
        { id: "p1", status: "ativo", evaluated_at: "2026-11-01" }, // devolutiva
        { id: "p2", status: "avaliacao", evaluated_at: "2026-11-02" }, // anamnese
        { id: "p3", status: "interessado", evaluated_at: null }, // autorização
        { id: "p4", status: "aguardando", evaluated_at: null }, // autorização
        { id: "p5", status: "avaliacao", evaluated_at: null }, // fora
        { id: "p6", status: "alta", evaluated_at: "2026-10-01" }, // fora
      ],
      devolutivas: [{ patient_id: "p1" }, { patient_id: "p6" }],
    });
    assert.deepEqual(metrics.patientStages, { autorizacao: 2, anamnese: 1, concluida: 1 });
    const c = calls.find((x) => x.table === "patients")!;
    assert.equal(filterVal(c, "eq", "clinic_id"), "clinic-1");
  });

  it("sem pacientes tudo zera", async () => {
    const { metrics } = await run({});
    assert.deepEqual(metrics.patientStages, { autorizacao: 0, anamnese: 0, concluida: 0 });
  });

  it("terapeutas sob contrato = perfis distintos com contrato aberto (valid_to nulo) na clínica", async () => {
    const { metrics, calls } = await run({ contracts: [{ profile_id: "a" }, { profile_id: "a" }, { profile_id: "b" }] });
    assert.equal(metrics.therapistsUnderContract, 2);
    const c = calls.find((x) => x.table === "therapist_contracts")!;
    assert.equal(filterVal(c, "eq", "profiles.clinic_id"), "clinic-1");
    assert.equal(hasFilter(c, "is", "valid_to"), true);
  });

  it("agendamentos do mês corrente (UTC) da clínica alimentam os cards", async () => {
    const { calls } = await run({});
    const c = calls.find((x) => isMonth(x.select))!;
    assert.equal(filterVal(c, "eq", "patients.clinic_id"), "clinic-1");
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-11-01T00:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), "2026-12-01T00:00:00.000Z");
  });

  it("sessões no mês = só status 'realizada' (sem exigir check-in)", async () => {
    const { metrics } = await run({
      month: [
        appt("1", "realizada", "r1", "2026-11-03T10:00:00Z"),
        appt("2", "realizada", "r1", "2026-11-04T10:00:00Z"),
        appt("3", "falta_familia", "r1", "2026-11-05T10:00:00Z"),
        appt("4", "agendada", "r1", "2026-11-25T10:00:00Z"),
      ],
    });
    assert.equal(metrics.sessionsThisMonth, 2);
  });
});

describe("getDashboardMetrics: barras de status", () => {
  it("conta por status, esconde zerados, ordena do maior para o menor e usa rótulo do estilo", async () => {
    const { metrics } = await run({
      month: [
        appt("1", "realizada", "r1", "2026-11-03T10:00:00Z"),
        appt("2", "falta_familia", "r1", "2026-11-04T10:00:00Z"),
        appt("3", "falta_familia", "r1", "2026-11-05T10:00:00Z"),
        appt("4", "falta_familia", "r1", "2026-11-06T10:00:00Z"),
        appt("5", "cancelada_clinica", "r1", "2026-11-07T10:00:00Z"),
        appt("6", "cancelada_clinica", "r1", "2026-11-08T10:00:00Z"),
      ],
    });
    assert.deepEqual(
      metrics.statusBars.map((b) => [b.status, b.label, b.count]),
      [
        ["falta_familia", "Falta", 3],
        ["cancelada_clinica", "Cancelada", 2],
        ["realizada", "Realizada", 1],
      ],
    );
    assert.equal(metrics.statusBars[0].tagClass, "st-falta");
  });

  it("PINADO: status fora do mapa de estilos (ex.: em_atendimento) fica de fora das barras", async () => {
    const { metrics } = await run({ month: [appt("1", "em_atendimento", "r1", "2026-11-03T10:00:00Z")] });
    assert.deepEqual(metrics.statusBars, []);
  });

  it("PINADO: cancelamentos de família, terapeuta e clínica aparecem em barras separadas com o mesmo rótulo 'Cancelada'", async () => {
    const { metrics } = await run({
      month: [
        appt("1", "cancelada_familia", "r1", "2026-11-03T10:00:00Z"),
        appt("2", "cancelada_terapeuta", "r1", "2026-11-03T11:00:00Z"),
      ],
    });
    assert.equal(metrics.statusBars.length, 2);
    assert.deepEqual(metrics.statusBars.map((b) => b.label), ["Cancelada", "Cancelada"]);
  });
});

describe("getDashboardMetrics: volume dos últimos 7 dias", () => {
  it("gera 7 dias terminando hoje (UTC), com rótulo do dia da semana e isToday só no último", async () => {
    const { metrics } = await run({});
    assert.deepEqual(
      metrics.dailyVolume.map((d) => [d.label, d.date.slice(0, 10), d.isToday]),
      [
        ["Qui", "2026-11-12", false],
        ["Sex", "2026-11-13", false],
        ["Sáb", "2026-11-14", false],
        ["Dom", "2026-11-15", false],
        ["Seg", "2026-11-16", false],
        ["Ter", "2026-11-17", false],
        ["Qua", "2026-11-18", true],
      ],
    );
    assert.equal(metrics.dailyVolume[0].date, "2026-11-12T00:00:00.000Z");
  });

  it("consulta a janela [00:00 do 1º dia, 00:00 do dia seguinte a hoje) numa única query", async () => {
    const { calls } = await run({});
    const c = calls.find((x) => isWeek(x.select))!;
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-11-12T00:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), "2026-11-19T00:00:00.000Z");
    assert.equal(calls.filter((x) => isWeek(x.select)).length, 1);
  });

  it("conta qualquer status (inclusive cancelados) no dia UTC do início; fora da janela é ignorado", async () => {
    const { metrics } = await run({
      week: [
        { starts_at: "2026-11-18T10:00:00Z" },
        { starts_at: "2026-11-18T23:59:59Z" },
        { starts_at: "2026-11-12T00:00:00Z" },
        { starts_at: "2026-11-11T23:59:59Z" },
      ],
    });
    assert.deepEqual(metrics.dailyVolume.map((d) => d.count), [1, 0, 0, 0, 0, 0, 2]);
  });

  it("PINADO: o dia é cortado em UTC; atendimento às 22:00 de Brasília (01:00Z) cai no dia seguinte", async () => {
    const { metrics } = await run({ week: [{ starts_at: "2026-11-17T01:00:00Z" }] });
    assert.equal(metrics.dailyVolume[5].count, 1); // 17/11 UTC
    const noite = await run({ week: [{ starts_at: "2026-11-17T22:00:00-03:00" }] }); // 01:00Z do dia 18
    assert.equal(noite.metrics.dailyVolume[6].count, 1);
    assert.equal(noite.metrics.dailyVolume[5].count, 0);
  });

  it("virada de mês: hoje dia 2 inclui os últimos dias do mês anterior", async () => {
    const { metrics } = await run({}, "2026-12-02T12:00:00Z");
    assert.deepEqual(
      metrics.dailyVolume.map((d) => d.date.slice(0, 10)),
      ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"],
    );
  });
});

describe("getDashboardMetrics: salas e ocupação (capacidade de 8h por dia útil)", () => {
  const rooms = [
    { id: "r1", name: "Sala 1" },
    { id: "r2", name: "Sala 2" },
  ];

  it("horas por sala = só sessões 'realizada' do mês, arredondadas a 1 casa; salas sem hora aparecem com 0", async () => {
    const { metrics } = await run({
      rooms,
      month: [
        appt("1", "realizada", "r1", "2026-11-03T10:00:00Z", 1.5),
        appt("2", "realizada", "r1", "2026-11-04T10:00:00Z", 0.75),
        appt("3", "falta_familia", "r2", "2026-11-05T10:00:00Z", 2),
        appt("4", "agendada", "r2", "2026-11-25T10:00:00Z", 2),
      ],
    });
    assert.deepEqual(metrics.roomBars, [
      { label: "Sala 1", hours: 2.3 },
      { label: "Sala 2", hours: 0 },
    ]);
  });

  it("consulta salas da clínica ordenadas por nome", async () => {
    const { calls } = await run({ rooms });
    const c = calls.find((x) => x.table === "rooms")!;
    assert.equal(filterVal(c, "eq", "clinic_id"), "clinic-1");
    assert.deepEqual(c.order, [{ col: "name", ascending: true }]);
  });

  it("ocupação = horas realizadas / (salas × dias úteis já decorridos × 8h): 13 dias úteis até 18/11", async () => {
    // 2 salas × 13 dias × 8h = 208h; 52h realizadas = 25%
    const month = Array.from({ length: 52 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms, month });
    assert.equal(metrics.roomOccupancyPct, 25);
  });

  it("PINADO: o dia de hoje inteiro entra na capacidade (dias úteis até hoje inclusive), mesmo no início da manhã", async () => {
    // 1 sala × 13 dias × 8h = 104h. 26h = 25%. Se hoje não entrasse (12 dias = 96h) daria 27%.
    const month = Array.from({ length: 26 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms: [rooms[0]], month }, "2026-11-18T00:30:00Z");
    assert.equal(metrics.roomOccupancyPct, 25);
  });

  it("PINADO: capacidade é 8h por dia nesta tela (a tela de inteligência usa 10h por dia para a mesma ideia)", async () => {
    // 1 sala × 13 dias úteis × 8h = 104h. 104h realizadas = 100%.
    const month = Array.from({ length: 104 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms: [rooms[0]], month });
    assert.equal(metrics.roomOccupancyPct, 100);
  });

  it("ocupação é limitada a 100%", async () => {
    const month = Array.from({ length: 300 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms: [rooms[0]], month });
    assert.equal(metrics.roomOccupancyPct, 100);
  });

  it("arredonda para inteiro", async () => {
    // 1 sala: 104h de capacidade; 7h = 6.73% -> 7
    const month = Array.from({ length: 7 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms: [rooms[0]], month });
    assert.equal(metrics.roomOccupancyPct, 7);
  });

  it("sem salas cadastradas a ocupação é nula", async () => {
    const { metrics } = await run({ rooms: [], month: [appt("1", "realizada", "r1", "2026-11-03T10:00:00Z")] });
    assert.equal(metrics.roomOccupancyPct, null);
  });

  it("PINADO: sem nenhum dia útil decorrido (dia 1 num domingo) a ocupação é nula", async () => {
    const { metrics } = await run({ rooms }, "2026-11-01T12:00:00Z");
    assert.equal(metrics.roomOccupancyPct, null);
  });

  it("PINADO: sábados e domingos não entram na capacidade (clínica atende aos sábados, mas aqui não conta)", async () => {
    // até sábado 14/11: dias úteis = 2-6, 9-13 = 10; 1 sala × 10 × 8 = 80h; 40h = 50%
    const month = Array.from({ length: 40 }, (_, i) => appt(`a${i}`, "realizada", "r1", "2026-11-03T10:00:00Z"));
    const { metrics } = await run({ rooms: [rooms[0]], month }, "2026-11-14T12:00:00Z");
    assert.equal(metrics.roomOccupancyPct, 50);
  });
});

describe("getDashboardMetrics: SLA de evolução em 24h por terapeuta", () => {
  const recent = (id: string, therapist: string, endsAt = "2026-11-10T11:00:00Z") => ({ id, therapist_id: therapist, ends_at: endsAt });

  it("busca realizadas da clínica dos últimos 30 dias", async () => {
    const { calls } = await run({});
    const c = calls.find((x) => isRecent(x.select))!;
    assert.equal(filterVal(c, "eq", "patients.clinic_id"), "clinic-1");
    assert.equal(filterVal(c, "eq", "status"), "realizada");
    assert.equal(filterVal(c, "gte", "starts_at"), new Date(Date.parse(NOW) - 30 * 86_400_000).toISOString());
  });

  it("sem realizadas não consulta perfis nem notas, e a lista fica vazia", async () => {
    const { metrics, calls } = await run({});
    assert.deepEqual(metrics.slaBars, []);
    assert.equal(calls.some((x) => x.table === "profiles"), false);
    assert.equal(calls.some((x) => x.table === "session_notes"), false);
  });

  it("nota exatamente 24h depois do fim conta no prazo; 1 ms depois não", async () => {
    const { metrics } = await run({
      recent: [recent("a", "t1"), recent("b", "t1")],
      therapists: [{ id: "t1", full_name: "Ana" }],
      notes: [
        { appointment_id: "a", created_at_server: "2026-11-11T11:00:00.000Z" },
        { appointment_id: "b", created_at_server: "2026-11-11T11:00:00.001Z" },
      ],
    });
    assert.deepEqual(metrics.slaBars, [{ label: "Ana", ratePct: 50, realized: 2 }]);
  });

  it("usa a nota mais antiga da sessão; sessão sem nota conta como atrasada", async () => {
    const { metrics } = await run({
      recent: [recent("a", "t1"), recent("b", "t1")],
      therapists: [{ id: "t1", full_name: "Ana" }],
      notes: [
        { appointment_id: "a", created_at_server: "2026-11-20T10:00:00Z" },
        { appointment_id: "a", created_at_server: "2026-11-10T12:00:00Z" },
      ],
    });
    assert.equal(metrics.slaBars[0].ratePct, 50);
  });

  it("ordena terapeutas pelo maior percentual; nome ausente vira '—'; arredonda para inteiro", async () => {
    const { metrics } = await run({
      recent: [recent("a1", "t1"), recent("a2", "t1"), recent("a3", "t1"), recent("b1", "t2"), recent("c1", "t3")],
      therapists: [{ id: "t1", full_name: "Ana" }, { id: "t2", full_name: "Bia" }],
      notes: [
        { appointment_id: "a1", created_at_server: "2026-11-10T12:00:00Z" },
        { appointment_id: "a2", created_at_server: "2026-11-10T13:00:00Z" },
        { appointment_id: "b1", created_at_server: "2026-11-10T12:00:00Z" },
        { appointment_id: "c1", created_at_server: "2026-11-10T12:00:00Z" },
      ],
    });
    assert.deepEqual(metrics.slaBars, [
      { label: "Bia", ratePct: 100, realized: 1 },
      { label: "—", ratePct: 100, realized: 1 },
      { label: "Ana", ratePct: 67, realized: 3 },
    ]);
  });

  it("consulta perfis só dos terapeutas que apareceram e notas só das sessões realizadas listadas", async () => {
    const { calls } = await run({
      recent: [recent("a", "t1"), recent("b", "t2"), recent("c", "t1")],
      therapists: [{ id: "t1", full_name: "Ana" }],
    });
    const p = calls.find((x) => x.table === "profiles")!;
    assert.deepEqual(filterVal(p, "in", "id"), ["t1", "t2"]);
    const n = calls.find((x) => x.table === "session_notes")!;
    assert.deepEqual(filterVal(n, "in", "appointment_id"), ["a", "b", "c"]);
  });
});

describe("getDashboardMetrics: NPS", () => {
  it("PINADO: 'nps' é a média simples das notas (arredondada), não promotores menos detratores", async () => {
    const { metrics } = await run({ surveys: [{ nps_score: 10 }, { nps_score: 9 }, { nps_score: 2 }, { nps_score: 8 }] });
    assert.equal(metrics.nps, 7); // (10+9+2+8)/4 = 7.25
  });

  it("ignora notas nulas; sem nenhuma nota devolve null", async () => {
    const a = await run({ surveys: [{ nps_score: null }, { nps_score: 6 }, { nps_score: 7 }] });
    assert.equal(a.metrics.nps, 7); // 6.5 arredonda para 7
    const b = await run({ surveys: [{ nps_score: null }] });
    assert.equal(b.metrics.nps, null);
    const c = await run({ surveys: [] });
    assert.equal(c.metrics.nps, null);
  });

  it("PINADO: a consulta de pesquisas não filtra por clínica nem por período", async () => {
    const { calls } = await run({});
    const c = calls.find((x) => x.table === "survey_responses")!;
    assert.deepEqual(c.filters, []);
  });
});
