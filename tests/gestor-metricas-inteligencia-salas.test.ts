process.env.TZ = "UTC";

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { checkedIn, findCall, hist, patient, runInteligencia } from "./helpers/gestor-metricas-inteligencia.ts";
import { filterVal } from "./helpers/gestor-metricas-supabase.ts";

// Testes de caracterização de getInteligenciaMetrics: ocupação de sala (10h/dia),
// capacidade Manhã/Tarde, alertas, estagiários, convênios, evasão, aniversários e leads.

afterEach(() => {
  process.env.TZ = "UTC";
  mock.timers.reset();
  mock.reset();
});

const room = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `Sala ${id}`, capacity: 1, specialty_id: null, is_evaluation_room: false, ...over });
const appt = (room_id: string | null, startsAt: string, hours: number) => ({
  id: `${room_id}-${startsAt}-${hours}`,
  room_id,
  starts_at: startsAt,
  ends_at: new Date(Date.parse(startsAt) + hours * 3_600_000).toISOString(),
  status: "realizada",
});

describe("ranking e ocupação de salas no período (capacidade de 10h por dia útil)", () => {
  it("ocupação = horas com check-in / (dias úteis do período × 10h); mês de nov/2026 tem 21 dias úteis = 210h por sala", async () => {
    const { m } = await runInteligencia({
      rooms: [room("r1"), room("r2")],
      roomAppts: [appt("r1", "2026-11-03T12:00:00Z", 1), appt("r1", "2026-11-04T12:00:00Z", 2.5)],
    });
    const r1 = m.roomRanking.find((r) => r.roomId === "r1")!;
    assert.equal(r1.bookedHours, 3.5);
    assert.equal(r1.occupancyPct, 1.7); // 3,5 / 210 = 1,667%
    assert.equal(r1.appointmentsCount, 2);
  });

  it("PINADO: aqui a capacidade é 10h por dia útil (a tela operacional usa 8h): 210h reservadas = 100% no mês", async () => {
    const { m } = await runInteligencia({ rooms: [room("r1")], roomAppts: [appt("r1", "2026-11-03T12:00:00Z", 210)] });
    assert.equal(m.roomRanking[0].occupancyPct, 100);
  });

  it("ocupação é limitada a 100%", async () => {
    const { m } = await runInteligencia({ rooms: [room("r1")], roomAppts: [appt("r1", "2026-11-03T12:00:00Z", 500)] });
    assert.equal(m.roomRanking[0].occupancyPct, 100);
  });

  it("período de 30 dias tem 22 dias úteis (220h por sala)", async () => {
    const { m } = await runInteligencia({ rooms: [room("r1")], roomAppts: [appt("r1", "2026-11-03T12:00:00Z", 22)] }, { period: "30days" });
    assert.equal(m.roomRanking[0].occupancyPct, 10);
  });

  it("PINADO: duração zero ou negativa não soma horas, mas a sessão AINDA conta em appointmentsCount; sala desconhecida ou nula é ignorada", async () => {
    const { m } = await runInteligencia({
      rooms: [room("r1")],
      roomAppts: [
        { id: "z", room_id: "r1", starts_at: "2026-11-03T12:00:00Z", ends_at: "2026-11-03T12:00:00Z", status: "realizada" },
        { id: "n", room_id: "r1", starts_at: "2026-11-03T13:00:00Z", ends_at: "2026-11-03T12:00:00Z", status: "realizada" },
        appt("rX", "2026-11-03T12:00:00Z", 5),
        appt(null, "2026-11-03T12:00:00Z", 5),
      ],
    });
    assert.equal(m.roomRanking.length, 1);
    assert.equal(m.roomRanking[0].appointmentsCount, 2);
    assert.equal(m.roomRanking[0].bookedHours, 0);
  });

  it("receita por sala vem do join de cobrança → sessão → sala (pago ou paid_at = pago; resto pendente); ordena por receita; ignora sala desconhecida/nula", async () => {
    const { m } = await runInteligencia({
      rooms: [room("r1"), room("r2", { is_evaluation_room: true }), room("r3")],
      billing: [
        { id: "1", amount: 100, status: "pago", paid_at: null, appointments: { room_id: "r1" } },
        { id: "2", amount: 40, status: "enviado", paid_at: null, appointments: { room_id: "r1" } },
        { id: "3", amount: 60, status: "enviado", paid_at: "2026-11-02T00:00:00Z", appointments: [{ room_id: "r2" }] },
        { id: "4", amount: 10, status: "pago", paid_at: null, appointments: { room_id: null } },
        { id: "5", amount: 10, status: "pago", paid_at: null, appointments: { room_id: "rX" } },
      ],
    });
    assert.deepEqual(
      m.roomRanking.map((r) => [r.roomId, r.totalRevenue, r.paidRevenue, r.pendingRevenue, r.isEvaluationRoom]),
      [
        ["r1", 140, 100, 40, false],
        ["r2", 60, 60, 0, true],
        ["r3", 0, 0, 0, false],
      ],
    );
    assert.equal(m.roomsTotalRevenue, 200);
  });

  it("média de ocupação = média simples das salas, 1 casa; sem salas = 0", async () => {
    const { m } = await runInteligencia({
      rooms: [room("r1"), room("r2"), room("r3")],
      roomAppts: [appt("r1", "2026-11-03T12:00:00Z", 3.5)],
    });
    assert.equal(m.roomsAvgOccupancyPct, 0.6);
    const vazio = await runInteligencia({});
    assert.equal(vazio.m.roomsAvgOccupancyPct, 0);
    assert.equal(vazio.m.roomsTotalRevenue, 0);
  });
});

describe("capacidade da clínica (Manhã 4h, Tarde 5h, Dia 10h por sala) e turnos", () => {
  const rooms = [room("r1"), room("r2")];
  const week = [
    appt("r1", "2026-11-18T09:00:00Z", 2), // hoje de manhã
    appt("r2", "2026-11-18T13:00:00Z", 1.5), // hoje à tarde
    appt("r1", "2026-11-16T08:00:00Z", 2), // segunda, semana atual
    appt("r2", "2026-11-03T10:00:00Z", 1), // só mês
    appt("r1", "2026-11-24T10:00:00Z", 1), // semana seguinte, só mês
    appt("rX", "2026-11-18T09:00:00Z", 9), // sala desconhecida
    appt("r1", "2026-11-18T10:00:00Z", 0), // duração zero
  ];

  it("soma horas por janela e calcula ocupação: manhã 8h, tarde 10h, dia 20h, semana 100h, mês 420h disponíveis para 2 salas", async () => {
    const { m } = await runInteligencia({ rooms, capacityAppts: week });
    assert.deepEqual(
      m.clinicCapacity.map((c) => [c.key, c.label, c.bookedHours, c.availableHours, c.occupancyPct, c.roomsConsidered]),
      [
        ["manha", "Manhã (hoje)", 2, 8, 25, 2],
        ["tarde", "Tarde (hoje)", 1.5, 10, 15, 2],
        ["dia", "Hoje (dia todo)", 3.5, 20, 17.5, 2],
        ["semana", "Semana atual", 5.5, 100, 5.5, 2],
        ["mes", "Mês atual", 7.5, 420, 1.8, 2],
      ],
    );
  });

  it("PINADO: o turno é decidido por getHours() do processo (hora local do servidor), manhã = antes das 12h; 12:00 vira tarde", async () => {
    const manha = await runInteligencia({ rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-18T11:59:00Z", 1)] });
    assert.equal(manha.m.clinicCapacity[0].bookedHours, 1);
    assert.equal(manha.m.clinicCapacity[1].bookedHours, 0);
    const tarde = await runInteligencia({ rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-18T12:00:00Z", 1)] });
    assert.equal(tarde.m.clinicCapacity[0].bookedHours, 0);
    assert.equal(tarde.m.clinicCapacity[1].bookedHours, 1);
  });

  it("PINADO: com o servidor em horário de Brasília o mesmo atendimento das 12:00Z (09:00 BRT) cai na MANHÃ; em UTC (Vercel) cai na tarde", async () => {
    process.env.TZ = "America/Sao_Paulo";
    const { m } = await runInteligencia({ rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-18T12:00:00Z", 1)] });
    assert.equal(m.clinicCapacity[0].bookedHours, 1);
    assert.equal(m.clinicCapacity[1].bookedHours, 0);
  });

  it("PINADO: o 'hoje' também segue o fuso do processo (02:00Z de 18/11 é hoje em UTC e ontem em Brasília)", async () => {
    const early = [appt("r1", "2026-11-18T02:00:00Z", 1)];
    const utc = await runInteligencia({ rooms: [room("r1")], capacityAppts: early });
    assert.equal(utc.m.clinicCapacity[2].bookedHours, 1);
    process.env.TZ = "America/Sao_Paulo";
    const sp = await runInteligencia({ rooms: [room("r1")], capacityAppts: early });
    assert.equal(sp.m.clinicCapacity[2].bookedHours, 0);
    assert.equal(sp.m.clinicCapacity[3].bookedHours, 1); // continua na semana
  });

  it("PINADO: sábado conta como dia NÃO útil: capacidade de hoje (manhã/tarde/dia) é 0 e a ocupação mostra 0 mesmo com atendimento", async () => {
    const { m } = await runInteligencia(
      { rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-21T10:00:00Z", 2)] },
      { now: "2026-11-21T15:00:00Z" },
    );
    const [manha, tarde, dia, semana] = m.clinicCapacity;
    assert.deepEqual([manha.availableHours, tarde.availableHours, dia.availableHours], [0, 0, 0]);
    assert.equal(dia.bookedHours, 2);
    assert.deepEqual([manha.occupancyPct, tarde.occupancyPct, dia.occupancyPct], [0, 0, 0]);
    assert.equal(semana.availableHours, 50); // 5 dias úteis × 10h × 1 sala
    assert.equal(semana.bookedHours, 2);
  });

  it("domingo: semana atual ainda é a de segunda anterior; hoje não é dia útil", async () => {
    const { m } = await runInteligencia(
      { rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-16T10:00:00Z", 3)] },
      { now: "2026-11-22T15:00:00Z" },
    );
    assert.equal(m.clinicCapacity[3].bookedHours, 3);
    assert.equal(m.clinicCapacity[2].availableHours, 0);
  });

  it("ocupação por janela é limitada a 100%", async () => {
    const { m } = await runInteligencia({ rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-18T13:00:00Z", 10)] });
    assert.equal(m.clinicCapacity[1].occupancyPct, 100);
  });

  it("sem salas: nada disponível e ocupação 0", async () => {
    const { m } = await runInteligencia({});
    assert.deepEqual(m.clinicCapacity.map((c) => [c.availableHours, c.occupancyPct, c.roomsConsidered]), Array(5).fill([0, 0, 0]));
  });
});

describe("alertas de capacidade por sala e turno (semana atual, limite 80%)", () => {
  it("alerta quando a ocupação do turno chega a 80%: manhã disponível 5 dias × 4h = 20h; tarde 5 × 5h = 25h; texto com % limitado a 100", async () => {
    const rooms = [room("r1", { name: "Sala Azul" }), room("r2", { name: "Sala Verde" }), room("r3", { name: "Sala Rosa" })];
    const { m } = await runInteligencia({
      rooms,
      capacityAppts: [
        appt("r1", "2026-11-16T08:00:00Z", 11), // manhã r1 = 11h, 55% (ignorado)
        appt("r1", "2026-11-17T08:00:00Z", 5), // soma 16h = 80% exato -> alerta
        appt("r2", "2026-11-16T12:00:00Z", 19), // tarde r2 = 19h/25 = 76% -> sem alerta
        appt("r2", "2026-11-16T08:00:00Z", 15.9), // manhã r2 = 79,5% -> sem alerta
        appt("r3", "2026-11-16T12:00:00Z", 26), // tarde r3 = 104% -> alerta capado em 100
      ],
    });
    assert.deepEqual(
      m.roomCapacityAlerts.map((a) => [a.roomId, a.shift, a.shiftLabel, a.occupancyPct, a.bookedHours, a.availableHours]),
      [
        ["r3", "tarde", "Tarde", 100, 26, 25],
        ["r1", "manha", "Manhã", 80, 16, 20],
      ],
    );
    assert.equal(m.roomCapacityAlerts[0].description, "Sala Rosa está a 100% da capacidade no turno da tarde nesta semana.");
    assert.equal(m.roomCapacityAlerts[1].description, "Sala Azul está a 80% da capacidade no turno da manhã nesta semana.");
  });

  it("sessões fora da semana atual não entram nos alertas", async () => {
    const { m } = await runInteligencia({ rooms: [room("r1")], capacityAppts: [appt("r1", "2026-11-24T08:00:00Z", 20), appt("r1", "2026-11-09T08:00:00Z", 20)] });
    assert.deepEqual(m.roomCapacityAlerts, []);
  });
});

describe("cobertura de estagiários por especialidade (check-ins da semana)", () => {
  const specialties = [
    { id: "s1", label: "Fono", intern_count: 2 },
    { id: "s2", label: "TO", intern_count: 5 },
    { id: "s3", label: "Psico", intern_count: 4 },
    { id: "s4", label: "ABA", intern_count: 0 },
    { id: "s5", label: "Fisio", intern_count: 3 },
  ];
  const rooms = [
    room("r1", { specialty_id: "s1" }),
    room("r2", { specialty_id: "s2" }),
    room("r3", { specialty_id: "s3" }),
    room("r4", { specialty_id: "s5" }),
    room("r5", { specialty_id: null }),
  ];
  const ck = (patient_id: string | null, room_id: string | null, types: unknown = { requires_intern_ratio: true }) => ({
    id: `${patient_id}-${room_id}`,
    patient_id,
    room_id,
    checkin_at: "2026-11-17T12:00:00Z",
    appointment_types: types,
  });

  const intern = [
    ...["p1", "p2", "p3", "p4", "p5"].map((p) => ck(p, "r1")),
    ck("p1", "r1"), // mesma criança de novo: conta 1 vez
    ck("p20", "r1", { requires_intern_ratio: false }), // não exige estagiário
    ...["p6", "p7"].map((p) => ck(p, "r2")),
    ck("p21", "r2", null), // tipo ausente exige estagiário por padrão
    ...["p8", "p9", "p10", "p11", "p12"].map((p) => ck(p, "r3")),
    ...["p13", "p14", "p15", "p16"].map((p) => ck(p, "r4")),
    ck("p30", "r5"), // sala sem especialidade
    ck("p31", null), // sem sala
    ck(null, "r1"), // sem paciente
  ];

  it("status por cobertura: <80% crítica, 80% a <100% atenção, >=100% adequada, sem criança = sem demanda; ordena do pior ao melhor, sem demanda por último", async () => {
    const { m } = await runInteligencia({ specialties, rooms, intern });
    assert.deepEqual(
      m.internCoverage.map((c) => [c.specialtyId, c.childrenCount, c.internsCount, c.coveragePct, c.status]),
      [
        ["s1", 5, 2, 40, "critica"],
        ["s5", 4, 3, 75, "critica"],
        ["s3", 5, 4, 80, "atencao"],
        ["s2", 3, 5, 166.7, "adequada"],
        ["s4", 0, 0, 0, "sem_demanda"],
      ],
    );
    assert.equal(m.internCoverageOverallPct, 82.4); // 14 estagiários / 17 crianças (só especialidades com demanda)
  });

  it("alerta de falta quando o déficit é >=20%: PINADO — cobertura de exatamente 80% é 'atenção' e MESMO ASSIM gera alerta; superávit nunca alerta", async () => {
    const { m } = await runInteligencia({ specialties, rooms, intern });
    assert.deepEqual(
      m.internShortageAlerts.map((a) => [a.specialtyId, a.deficitPct]),
      [
        ["s1", 60],
        ["s5", 25],
        ["s3", 20],
      ],
    );
    assert.equal(m.internShortageAlerts[0].description, "Fono teve 5 criança(s) com check-in nesta semana e apenas 2 estagiário(s) contratado(s).");
  });

  it("sem especialidades: cobertura geral 0 e nenhuma lista", async () => {
    const { m } = await runInteligencia({ rooms, intern });
    assert.deepEqual([m.internCoverage, m.internShortageAlerts, m.internCoverageOverallPct], [[], [], 0]);
  });

  it("sem demanda ordena alfabeticamente entre si; especialidades ativas são filtradas na consulta", async () => {
    const { m, calls } = await runInteligencia({
      specialties: [{ id: "a", label: "Zeta", intern_count: 1 }, { id: "b", label: "Alfa", intern_count: 1 }],
    });
    assert.deepEqual(m.internCoverage.map((c) => c.specialtyLabel), ["Alfa", "Zeta"]);
    assert.equal(filterVal(findCall(calls, "specialties"), "eq", "active"), true);
  });
});

describe("pacientes por convênio e receita por convênio", () => {
  const ins = (patient_id: string, insurer_id: string | null, insurers: unknown = null, is_private = false) => ({ patient_id, insurer_id, is_private, insurers });
  const insurers = [{ id: "i1", name: "Unimed" }, { id: "i2", name: "Bradesco" }];

  it("conta cada paciente ativo (com check-in) uma vez; particular/sem convênio recebe o restante; convênios sem paciente aparecem com 0", async () => {
    const list = ["a", "b", "c", "d"].map((id) => checkedIn(id));
    const inactive = checkedIn("e", "2026-11-03T12:00:00Z", { status: "alta" });
    const { m } = await runInteligencia({
      insurers,
      patients: [...list.map((x) => x.patient), inactive.patient, patient("lead")],
      history: [...list.map((x) => x.history), inactive.history, hist("lead", "agendada")],
      patientInsurance: [
        ins("a", "i1", { id: "i1", name: "Unimed" }),
        ins("a", "i2", { id: "i2", name: "Bradesco" }), // 2º vínculo do mesmo paciente é ignorado
        ins("b", null, null, true), // particular: pula e NÃO marca o paciente
        ins("b", "i2", { id: "i2", name: "Bradesco" }), // PINADO: o 2º vínculo de quem tinha um particular antes conta no convênio
        ins("c", "i1", { id: "i1", name: "Unimed" }, true), // particular marcado, mesmo com convênio preenchido: não conta
        ins("d", "i3", [{ id: "i3", name: "Amil" }]), // convênio fora da lista, join em array
        ins("e", "i1", { id: "i1", name: "Unimed" }), // inativo: ignorado
        ins("lead", "i1", { id: "i1", name: "Unimed" }), // lead: ignorado
      ],
    });
    assert.deepEqual(
      m.patientsByInsurer.map((r) => [r.insurerId, r.insurerName, r.patientCount, r.percentage]),
      [
        ["i1", "Unimed", 1, 25],
        ["i2", "Bradesco", 1, 25],
        ["particular", "Particular / sem convênio", 1, 25],
        ["i3", "Amil", 1, 25],
      ],
    );
    assert.equal(m.pacientesAtivos, 4);
  });

  it("nome do convênio ausente no join vira 'Plano de Saúde'; sem pacientes todas as contagens e % são 0", async () => {
    const x = checkedIn("x");
    const { m } = await runInteligencia({
      patients: [x.patient],
      history: [x.history],
      patientInsurance: [ins("x", "i9", null)],
    });
    assert.equal(m.patientsByInsurer.find((r) => r.insurerId === "i9")!.insurerName, "Plano de Saúde");
    const vazio = await runInteligencia({ insurers });
    assert.deepEqual(vazio.m.patientsByInsurer.map((r) => [r.patientCount, r.percentage]), [[0, 0], [0, 0], [0, 0]]);
  });

  const bill = (id: string, amount: number, status: string, insurerId: string | null, name: string | null, asArray = false, appointment_id = id) => ({
    id,
    amount,
    status,
    paid_at: null,
    appointment_id,
    appointments: null,
    billing_periods: insurerId
      ? { insurer_id: insurerId, insurers: name ? (asArray ? [{ id: insurerId, name }] : { id: insurerId, name }) : null }
      : null,
  });

  it("receita por convênio ignora glosado e itens sem período; percentuais sobre o total; ordena por receita; nome ausente = 'Plano de Saúde'", async () => {
    const { m } = await runInteligencia({
      billing: [
        bill("1", 100, "pago", "i1", "Unimed"),
        bill("2", 50, "enviado", "i1", "Unimed"),
        bill("3", 200, "glosado", "i1", "Unimed"),
        bill("4", 50, "pago", "i2", "Bradesco", true),
        bill("5", 25, "pago", null, null),
        bill("6", 0, "pago", "i3", null),
      ],
    });
    assert.deepEqual(
      m.revenueByInsurer.map((r) => [r.insurerId, r.insurerName, r.totalRevenue, r.percentage]),
      [
        ["i1", "Unimed", 150, 75],
        ["i2", "Bradesco", 50, 25],
        ["i3", "Plano de Saúde", 0, 0],
      ],
    );
  });

  it("concentração: glosado entra separado, ticket médio por sessão distinta, risco pelo top-3 (>=80 alta, >=60 média, senão baixa)", async () => {
    const alta = await runInteligencia({
      billing: [bill("1", 100, "pago", "i1", "Unimed", false, "s1"), bill("2", 50, "pago", "i1", "Unimed", false, "s2"), bill("3", 200, "glosado", "i1", "Unimed", false, "s3"), bill("4", 50, "pago", "i2", "Bradesco", false, "s4")],
    });
    const c = alta.m.insurerConcentration;
    assert.equal(c.total, 200);
    assert.equal(c.top3SharePct, 100);
    assert.equal(c.riskLevel, "alta");
    assert.deepEqual(
      c.rows.map((r) => [r.insurerId, r.revenue, r.glosado, r.sessions, r.ticketMedio, r.sharePct]),
      [
        ["i1", 150, 200, 2, 75, 75],
        ["i2", 50, 0, 1, 50, 25],
      ],
    );
    const limite = await runInteligencia({
      billing: [bill("l1", 45, "pago", "i1", "A"), bill("l2", 25, "pago", "i2", "B"), bill("l3", 15, "pago", "i3", "C"), bill("l4", 15, "pago", "i4", "D")],
    });
    assert.equal(limite.m.insurerConcentration.top3SharePct, 85);
    assert.equal(limite.m.insurerConcentration.riskLevel, "alta");
    const sessenta = await runInteligencia({
      billing: [25, 22, 18, 18, 17].map((v, i) => bill(`m${i}`, v, "pago", `i${i}`, `I${i}`)),
    });
    assert.equal(sessenta.m.insurerConcentration.top3SharePct, 65);
    assert.equal(sessenta.m.insurerConcentration.riskLevel, "media");
    const quatro = await runInteligencia({
      billing: ["i1", "i2", "i3", "i4"].map((id, i) => bill(`q${i}`, 100, "pago", id, id)),
    });
    assert.equal(quatro.m.insurerConcentration.top3SharePct, 75);
    assert.equal(quatro.m.insurerConcentration.riskLevel, "media");
    const seis = await runInteligencia({
      billing: ["i1", "i2", "i3", "i4", "i5", "i6"].map((id, i) => bill(`q${i}`, 100, "pago", id, id)),
    });
    assert.equal(seis.m.insurerConcentration.top3SharePct, 50.1);
    assert.equal(seis.m.insurerConcentration.riskLevel, "baixa");
  });
});

describe("evasão", () => {
  it("evadido = paciente com check-in nos status inativo/evadido/desligado ('alta' não é evasão); taxa sobre todos os pacientes com check-in (inclui inativos)", async () => {
    const statuses = ["inativo", "evadido", "desligado", "alta", "ativo", "ativo"];
    const list = statuses.map((status, i) => checkedIn(`p${i}`, "2026-11-03T12:00:00Z", { status }));
    const { m } = await runInteligencia({
      patients: [...list.map((x) => x.patient), patient("lead", { status: "evadido" })],
      history: [...list.map((x) => x.history), hist("lead", "agendada")],
    });
    assert.equal(m.evadedPatientsStat.totalEvaded, 3);
    assert.equal(m.evadedPatientsStat.evadedRatePct, 50);
    assert.deepEqual(m.evadedPatientsStat.list.map((p) => p.status), ["inativo", "evadido", "desligado"]);
    assert.equal(m.evadedPatientsStat.list[0].name, "Paciente p0");
  });

  it("a lista mostra no máximo 10, mas o total conta todos; sem pacientes tudo é 0", async () => {
    const list = Array.from({ length: 12 }, (_, i) => checkedIn(`p${i}`, "2026-11-03T12:00:00Z", { status: "evadido" }));
    const { m } = await runInteligencia({ patients: list.map((x) => x.patient), history: list.map((x) => x.history) });
    assert.equal(m.evadedPatientsStat.totalEvaded, 12);
    assert.equal(m.evadedPatientsStat.list.length, 10);
    assert.equal(m.evadedPatientsStat.evadedRatePct, 100);
    const vazio = await runInteligencia({});
    assert.deepEqual(vazio.m.evadedPatientsStat, { totalEvaded: 0, evadedRatePct: 0, list: [] });
  });
});

describe("aniversariantes", () => {
  const b = (id: string, name: string, birth: string | null, checkin = true) => {
    const p = patient(id, { full_name: name, birth_date: birth });
    return { patient: p, history: checkin ? hist(id, "realizada", "2026-11-03T12:00:00Z") : hist(id, "agendada") };
  };
  const list = [
    b("b1", "Ana Souza", "2018-11-30"),
    b("b2", "Bia Lima", "2019-11-05"),
    b("b3", "ANA  SOUZÁ", "2018-11-30"), // duplicado (nome sem acento/caixa + nascimento)
    b("b4", "Caio Lead", "2018-11-10", false),
    b("b5", "Dani Sem Data", null),
    b("b6", "Edu Outubro", "2018-10-10"),
    b("b7", "Fabi Recém", "2026-11-12"),
    b("b8", "Gui Antigo", "1900-11-14"),
  ];
  const scenario = { patients: list.map((x) => x.patient), history: list.map((x) => x.history) };

  it("lista só pacientes (com check-in) com nascimento no mês do período, sem duplicados, ordenados pelo dia; idade = ano atual - ano de nascimento (0 ou >=120 some)", async () => {
    const { m } = await runInteligencia(scenario);
    assert.deepEqual(
      m.aniversariantes.map((a) => [a.id, a.birthDay, a.formattedDate, a.age, a.type]),
      [
        ["b2", 5, "05/11", 7, "paciente"],
        ["b7", 12, "12/11", undefined, "paciente"],
        ["b8", 14, "14/11", undefined, "paciente"],
        ["b1", 30, "30/11", 8, "paciente"],
      ],
    );
  });

  it("PINADO: a idade ignora se o aniversário já passou (nasceu em 30/11/2018, em 18/11/2026 mostra 8)", async () => {
    const { m } = await runInteligencia(scenario);
    assert.equal(m.aniversariantes.find((a) => a.id === "b1")!.age, 8);
  });

  it("PINADO: duplicado — se o 1º cadastro for lead (sem check-in) o 2º, com check-in, é quem aparece", async () => {
    const lead = b("d1", "Hugo Dup", "2018-11-02", false);
    const ok = b("d2", "hugo dup", "2018-11-02");
    const { m } = await runInteligencia({ patients: [lead.patient, ok.patient], history: [lead.history, ok.history] });
    assert.deepEqual(m.aniversariantes.map((a) => a.id), ["d2"]);
  });

  it("o mês acompanha o INÍCIO do período: prev_month e 30days mostram outubro", async () => {
    const prev = await runInteligencia(scenario, { period: "prev_month" });
    assert.deepEqual(prev.m.aniversariantes.map((a) => a.id), ["b6"]);
    const d30 = await runInteligencia(scenario, { period: "30days" });
    assert.deepEqual(d30.m.aniversariantes.map((a) => a.id), ["b6"]);
  });
});

describe("leads (cadastros sem check-in)", () => {
  it("lead = sem check-in e fora de alta/evadido/inativo/desligado; agendado = tem agendamento válido (não cancelado/remarcado); entrada no período vs anterior", async () => {
    const c1 = checkedIn("c1", "2026-11-03T12:00:00Z", { created_at: "2026-11-02T10:00:00Z" });
    const patients = [
      c1.patient,
      patient("l1", { status: "interessado", created_at: "2026-11-05T10:00:00Z" }),
      patient("l2", { status: "avaliacao", created_at: "2026-10-15T10:00:00Z" }),
      patient("l3", { status: "alta", created_at: "2026-11-06T10:00:00Z" }),
      patient("l4", { status: "pausado", created_at: "2026-11-01T00:00:00.000Z" }),
      patient("l5", { status: "evadido", created_at: "2026-10-31T23:59:59.999Z" }),
    ];
    const { m } = await runInteligencia({
      patients,
      history: [c1.history, hist("l1", "agendada"), hist("l4", "cancelada_familia"), hist("l4", "remarcada")],
    });
    assert.deepEqual(m.leads, { total: 3, scheduledNoCheckin: 1, noSchedule: 2, newInPeriod: 4, newInPrevPeriod: 2 });
  });
});

describe("quadros delegados dentro do retorno", () => {
  it("monta equipe, mapa de calor, funil, PLR e guias a partir das mesmas consultas", async () => {
    const { m, calls } = await runInteligencia({
      therapists: [{ id: "t1", full_name: "Ana" }],
      current: [{ id: "a1", status: "realizada", starts_at: "2026-11-18T14:00:00Z", ends_at: "2026-11-18T15:00:00Z", checkin_at: "2026-11-18T15:00:00Z", patient_id: "p", room_id: "r1", therapist_id: "t1", cancelled_at: null }],
      guias: [
        { id: "g1", approved_at: "2026-11-05T12:00:00Z", created_at: "2026-11-01T00:00:00Z", sessions_authorized: 20, patient_insurance: { insurer_id: "i1", insurers: { name: "Unimed" } } },
      ],
    });
    assert.deepEqual(m.teamProductivity.rows.map((r) => [r.therapistId, r.name, r.realized]), [["t1", "Ana", 1]]);
    const cell = m.weekHourHeatmap.cells.find((c) => c.dow === 3 && c.hour === 12)!;
    assert.equal(cell.count, 1);
    assert.equal(m.onboardingFunnel.stages.length, 4);
    assert.deepEqual(m.plrTrend, { months: [], rows: [] });
    assert.deepEqual(m.guiasAutorizadas, [{ id: "g1", insurerId: "i1", insurerName: "Unimed", month: "2026-11", sessions: 20, value: null }]);
    assert.equal(calls.filter((c) => c.table === "targets").length, 1);
  });
});
