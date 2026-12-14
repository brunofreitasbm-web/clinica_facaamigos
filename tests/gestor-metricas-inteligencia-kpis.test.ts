process.env.TZ = "UTC";

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { filterVal, hasFilter } from "./helpers/gestor-metricas-supabase.ts";
import { NOW, checkedIn, findCall, hist, patient, runInteligencia, selectHas, selectIs } from "./helpers/gestor-metricas-inteligencia.ts";

// Testes de caracterização de getInteligenciaMetrics (app/gestor/inteligencia/data.ts):
// janelas de período, KPIs de atendimento, cobranças, horas economizadas, fluxo por hora,
// salas ao vivo, WhatsApp, pacientes ativos e caminhos de erro.

afterEach(() => {
  process.env.TZ = "UTC";
  mock.timers.reset();
  mock.reset();
});

const CURRENT = selectHas("therapist_id, cancelled_at");
const PREV = selectIs("id, status, checkin_at, patients!inner(clinic_id)");

const cur = (id: string, status: string, startsAt: string, checkin: string | null = null, extra: Record<string, unknown> = {}) => ({
  id,
  status,
  starts_at: startsAt,
  ends_at: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
  checkin_at: checkin,
  patient_id: "p",
  room_id: "r1",
  therapist_id: "t1",
  cancelled_at: null,
  ...extra,
});

describe("janelas de período", () => {
  it("mês (padrão): atual = mês corrente UTC; anterior = mesma duração imediatamente antes", async () => {
    const { calls } = await runInteligencia({});
    const c = findCall(calls, "appointments", CURRENT);
    assert.equal(filterVal(c, "eq", "patients.clinic_id"), "clinic-1");
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-11-01T00:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), "2026-12-01T00:00:00.000Z");
    const p = findCall(calls, "appointments", PREV);
    assert.equal(filterVal(p, "gte", "starts_at"), "2026-10-02T00:00:00.000Z");
    assert.equal(filterVal(p, "lt", "starts_at"), "2026-11-01T00:00:00.000Z");
  });

  it("chave desconhecida cai no mês corrente", async () => {
    const { calls } = await runInteligencia({}, { period: "qualquer" });
    assert.equal(filterVal(findCall(calls, "appointments", CURRENT), "gte", "starts_at"), "2026-11-01T00:00:00.000Z");
  });

  it("30days: últimos 30 dias até agora; anterior = os 30 dias antes", async () => {
    const { calls } = await runInteligencia({}, { period: "30days" });
    const c = findCall(calls, "appointments", CURRENT);
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-10-19T15:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), NOW);
    const p = findCall(calls, "appointments", PREV);
    assert.equal(filterVal(p, "gte", "starts_at"), "2026-09-19T15:00:00.000Z");
    assert.equal(filterVal(p, "lt", "starts_at"), "2026-10-19T15:00:00.000Z");
  });

  it("prev_month: do dia 1 às 00:00 ao último dia às 23:59:59 do mês anterior (UTC)", async () => {
    const { calls } = await runInteligencia({}, { period: "prev_month" });
    const c = findCall(calls, "appointments", CURRENT);
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-10-01T00:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), "2026-10-31T23:59:59.000Z");
  });

  it("PINADO: em prev_month o fim usa lt 23:59:59, então a última sessão do mês (a partir de 23:59:59) não entra; o período anterior tem 1s a menos de duração", async () => {
    const { calls } = await runInteligencia({}, { period: "prev_month" });
    const p = findCall(calls, "appointments", PREV);
    assert.equal(filterVal(p, "gte", "starts_at"), "2026-08-31T00:00:01.000Z");
    assert.equal(filterVal(p, "lt", "starts_at"), "2026-10-01T00:00:00.000Z");
  });

  it("janelas ao vivo: salas em tempo real (check-in sem check-out, em curso agora) e check-ins da semana (segunda a domingo)", async () => {
    const { calls } = await runInteligencia({});
    const live = findCall(calls, "appointments", selectIs("id, room_id, starts_at, ends_at, status, patient_id, patients!inner(clinic_id)"));
    assert.equal(filterVal(live, "lte", "starts_at"), NOW);
    assert.equal(filterVal(live, "gte", "ends_at"), NOW);
    assert.equal(hasFilter(live, "is", "checkout_at"), true);
    assert.equal(hasFilter(live, "not.is", "checkin_at"), true);
    const intern = findCall(calls, "appointments", selectHas("appointment_types"));
    assert.equal(filterVal(intern, "gte", "checkin_at"), "2026-11-16T00:00:00.000Z");
    assert.equal(filterVal(intern, "lt", "checkin_at"), "2026-11-23T00:00:00.000Z");
  });

  it("consulta de capacidade cobre o maior intervalo entre semana atual e mês atual (domingo 1/11 puxa a semana de 26/10)", async () => {
    const { calls } = await runInteligencia({}, { now: "2026-11-01T12:00:00Z" });
    const cap = calls.filter((c) => c.table === "appointments" && c.select === "id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)");
    assert.equal(cap.length, 2);
    assert.equal(filterVal(cap[1], "gte", "starts_at"), "2026-10-26T00:00:00.000Z");
    assert.equal(filterVal(cap[1], "lt", "starts_at"), "2026-12-01T00:00:00.000Z");
  });

  it("quadro de atendimentos por sala exige check-in e exclui status que não ocorreram", async () => {
    const { calls } = await runInteligencia({});
    const room = calls.filter((c) => c.table === "appointments" && c.select === "id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)")[0];
    assert.equal(hasFilter(room, "not.is", "checkin_at"), true);
    const excluded = filterVal(room, "not.in", "status") as string;
    assert.match(excluded, /^\(.*cancelada_familia.*\)$/);
  });

  it("cobranças filtradas pela data da sessão do período", async () => {
    const { calls } = await runInteligencia({}, { period: "30days" });
    const b = findCall(calls, "billing_items");
    assert.equal(filterVal(b, "eq", "appointments.patients.clinic_id"), "clinic-1");
    assert.equal(filterVal(b, "gte", "appointments.starts_at"), "2026-10-19T15:00:00.000Z");
    assert.equal(filterVal(b, "lt", "appointments.starts_at"), NOW);
  });
});

describe("KPIs de atendimento (só sessões com check-in)", () => {
  const month = [
    cur("a1", "realizada", "2026-11-03T12:00:00Z", "2026-11-03T11:55:00Z"),
    cur("a2", "agendada", "2026-11-04T12:00:00Z"),
    cur("a3", "falta_familia", "2026-11-05T12:00:00Z", "2026-11-05T11:55:00Z"),
    cur("a4", "cancelada_familia", "2026-11-06T12:00:00Z"),
  ];

  it("totalAppointments conta só check-in; scheduledAppointments conta a agenda toda; anterior conta só check-in", async () => {
    const { m } = await runInteligencia({
      current: month,
      prev: [
        { id: "x", status: "realizada", checkin_at: "2026-10-05T12:00:00Z" },
        { id: "y", status: "realizada", checkin_at: null },
      ],
    });
    assert.equal(m.totalAppointments, 2);
    assert.equal(m.scheduledAppointments, 4);
    assert.equal(m.prevMonthAppointments, 1);
    assert.equal(m.growthPct, 100);
  });

  it("crescimento percentual com 2 casas; pode ser negativo", async () => {
    const prev = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, status: "realizada", checkin_at: "2026-10-05T12:00:00Z" }));
    const igual = await runInteligencia({ current: month, prev: prev(2) });
    assert.equal(igual.m.growthPct, 0);
    const three = await runInteligencia({ current: month, prev: prev(3) });
    assert.equal(three.m.growthPct, -33.33);
    const half = await runInteligencia({ current: month, prev: prev(1) });
    assert.equal(half.m.growthPct, 100);
    const one = await runInteligencia({ current: [month[0]], prev: prev(3) });
    assert.equal(one.m.growthPct, -66.67);
  });

  it("sem período anterior: crescimento 100 se houve atendimento, 0 se não houve", async () => {
    const a = await runInteligencia({ current: month, prev: [] });
    assert.equal(a.m.growthPct, 100);
    const b = await runInteligencia({ current: [month[1]], prev: [] });
    assert.equal(b.m.totalAppointments, 0);
    assert.equal(b.m.growthPct, 0);
  });
});

describe("rosca de status", () => {
  it("conta a agenda inteira (com ou sem check-in) na ordem do mapa de estilos, com 'Outros' para status desconhecidos", async () => {
    const { m } = await runInteligencia({
      current: [
        cur("1", "realizada", "2026-11-03T12:00:00Z", "2026-11-03T12:00:00Z"),
        cur("2", "realizada", "2026-11-04T12:00:00Z"),
        cur("3", "agendada", "2026-11-05T12:00:00Z"),
        cur("4", "falta_familia", "2026-11-06T12:00:00Z"),
        cur("5", "cancelada_clinica", "2026-11-07T12:00:00Z"),
        cur("6", "em_atendimento", "2026-11-08T12:00:00Z"),
        cur("7", "remarcada", "2026-11-09T12:00:00Z"),
      ],
    });
    assert.equal(m.statusTotalCount, 7);
    assert.deepEqual(
      m.statusDonut.map((d) => [d.status, d.label, d.count, d.pct]),
      [
        ["agendada", "A confirmar", 1, 14.3],
        ["realizada", "Realizada", 2, 28.6],
        ["falta_familia", "Falta", 1, 14.3],
        ["cancelada_clinica", "Cancelada", 1, 14.3],
        ["remarcada", "Remarcada", 1, 14.3],
        ["outros", "Outros", 1, 14.3],
      ],
    );
  });

  it("PINADO: só realizada, agendada e confirmada têm cor própria; falta_familia e cancelamentos usam o cinza padrão (a chave do mapa de cores é 'falta', não 'falta_familia')", async () => {
    const { m } = await runInteligencia({
      current: [
        cur("1", "realizada", "2026-11-03T12:00:00Z"),
        cur("2", "agendada", "2026-11-03T13:00:00Z"),
        cur("3", "confirmada", "2026-11-03T14:00:00Z"),
        cur("4", "falta_familia", "2026-11-03T15:00:00Z"),
        cur("5", "cancelada_familia", "2026-11-03T16:00:00Z"),
        cur("6", "xpto", "2026-11-03T17:00:00Z"),
      ],
    });
    const colors = Object.fromEntries(m.statusDonut.map((d) => [d.status, d.color]));
    assert.deepEqual(colors, {
      agendada: "var(--status-agendada)",
      confirmada: "var(--status-confirmada)",
      realizada: "var(--status-realizada)",
      falta_familia: "var(--color-neutral-600)",
      cancelada_familia: "var(--color-neutral-600)",
      outros: "var(--color-neutral-600)",
    });
  });

  it("sem agendamentos: rosca vazia", async () => {
    const { m } = await runInteligencia({});
    assert.deepEqual(m.statusDonut, []);
    assert.equal(m.statusTotalCount, 0);
  });
});

describe("volume e novos pacientes por 'semana' do período", () => {
  it("mês de 30 dias vira 4 janelas de 8 dias, a última cortada no fim do mês; contagem usa só check-in; limite inferior inclusivo", async () => {
    const { m } = await runInteligencia({
      current: [
        cur("a", "realizada", "2026-11-08T23:59:59Z", "2026-11-08T23:59:59Z"),
        cur("b", "realizada", "2026-11-09T00:00:00Z", "2026-11-09T00:00:00Z"),
        cur("c", "realizada", "2026-11-20T10:00:00Z", "2026-11-20T10:00:00Z"),
        cur("d", "realizada", "2026-11-30T10:00:00Z", "2026-11-30T10:00:00Z"),
        cur("e", "agendada", "2026-11-02T10:00:00Z"),
      ],
    });
    assert.deepEqual(m.weeklyVolume.map((w) => w.count), [1, 1, 1, 1]);
    assert.equal(m.weeklyVolume.length, 4);
    assert.match(m.weeklyVolume[0].weekLabel, /^Semana 1 \(01/);
    assert.match(m.weeklyVolume[3].weekLabel, /^Semana 4 \(25/);
    assert.equal(m.weeklyVolume[0].startDate, "2026-11-01T00:00:00.000Z");
    assert.equal(m.weeklyVolume[0].endDate, "2026-11-09T00:00:00.000Z");
    assert.equal(m.weeklyVolume[3].endDate, "2026-12-01T00:00:00.000Z");
  });

  it("prev_month também gera 4 janelas, a última terminando em 23:59:59 do último dia", async () => {
    const { m } = await runInteligencia({}, { period: "prev_month" });
    assert.equal(m.weeklyVolume.length, 4);
    assert.equal(m.weeklyVolume[3].endDate, "2026-10-31T23:59:59.000Z");
  });

  it("novos pacientes por janela = 1º check-in (histórico) caiu na janela; lead sem check-in e check-in antigo não contam", async () => {
    const a = checkedIn("a", "2026-11-03T12:00:00Z");
    const b = checkedIn("b", "2026-11-10T12:00:00Z");
    const old = checkedIn("old", "2026-10-25T12:00:00Z");
    const { m } = await runInteligencia({
      patients: [a.patient, b.patient, old.patient, patient("lead")],
      history: [a.history, b.history, old.history, hist("lead", "agendada")],
    });
    assert.deepEqual(m.newPatientsWeekly.map((w) => w.newCount), [1, 1, 0, 0]);
    assert.equal(m.newPatientsWeekly[0].weekLabel, m.weeklyVolume[0].weekLabel);
  });

  it("o 1º check-in vem do mais antigo entre vários", async () => {
    const a = patient("a");
    const { m } = await runInteligencia({
      patients: [a],
      history: [hist("a", "realizada", "2026-11-20T12:00:00Z"), hist("a", "realizada", "2026-11-03T12:00:00Z")],
    });
    assert.deepEqual(m.newPatientsWeekly.map((w) => w.newCount), [1, 0, 0, 0]);
  });
});

describe("cobranças", () => {
  it("separa recebido (status pago OU paid_at preenchido) de pendente; glosado conta como pendente; valor nulo vira 0", async () => {
    const { m } = await runInteligencia({
      billing: [
        { id: "1", amount: 100, status: "pago", paid_at: null },
        { id: "2", amount: "50.5", status: "enviado", paid_at: "2026-11-05T00:00:00Z" },
        { id: "3", amount: 30, status: "glosado", paid_at: null },
        { id: "4", amount: null, status: "pendente", paid_at: null },
      ],
    });
    assert.equal(m.totalCobrancas, 4);
    assert.equal(m.valorTotalCobrancas, 180.5);
    assert.equal(m.valorRecebido, 150.5);
    assert.equal(m.valorPendente, 30);
  });

  it("sem cobranças tudo zera", async () => {
    const { m } = await runInteligencia({});
    assert.deepEqual([m.totalCobrancas, m.valorTotalCobrancas, m.valorRecebido, m.valorPendente], [0, 0, 0, 0]);
  });
});

describe("horas economizadas pelos bots", () => {
  it("4 min por pré-cadastro validado + 2 min por FAQ resolvida + 10 min por lead de convênio agendado, em horas arredondadas", async () => {
    const { m } = await runInteligencia({ drafts: 15, faq: 30, intakeLeads: 3 });
    assert.equal(m.horasEconomizadas, 3); // 150 min = 2,5h -> 3
  });

  it("PINADO: arredondamento é para o inteiro mais próximo com meio para cima (30 min viram 1h; 29 min viram 0h)", async () => {
    const meia = await runInteligencia({ drafts: 7, faq: 1, intakeLeads: 0 }); // 28 + 2 = 30 min
    assert.equal(meia.m.horasEconomizadas, 1);
    const quase = await runInteligencia({ drafts: 6, faq: 2, intakeLeads: 0 }); // 24 + 4 = 28 min
    assert.equal(quase.m.horasEconomizadas, 0);
  });

  it("contagens nulas valem zero", async () => {
    const { m } = await runInteligencia({ drafts: null, faq: null, intakeLeads: null });
    assert.equal(m.horasEconomizadas, 0);
  });

  it("filtros de cada fonte: rascunho validado e processado no período; FAQ de paciente não escalada; lead com agendamento no período", async () => {
    const { calls } = await runInteligencia({});
    const d = findCall(calls, "registration_drafts");
    assert.equal(d.head, true);
    assert.equal(hasFilter(d, "not.is", "processed_at"), true);
    assert.equal(hasFilter(d, "not.is", "validated_at"), true);
    assert.equal(filterVal(d, "gte", "validated_at"), "2026-11-01T00:00:00.000Z");
    const f = findCall(calls, "twilio_conversations");
    assert.equal(filterVal(f, "eq", "kind"), "patient");
    assert.equal(hasFilter(f, "is", "escalated_at"), true);
    assert.equal(filterVal(f, "lt", "last_message_at"), "2026-12-01T00:00:00.000Z");
    const i = findCall(calls, "insurance_intake_leads");
    assert.equal(hasFilter(i, "not.is", "scheduled_at"), true);
    assert.equal(filterVal(i, "gte", "scheduled_at"), "2026-11-01T00:00:00.000Z");
  });
});

describe("fluxo por hora (check-ins no horário de Brasília)", () => {
  const flow = (checkins: string[]) =>
    checkins.map((iso, i) => cur(`f${i}`, "realizada", "2026-11-03T12:00:00Z", iso));

  it("devolve as horas 8 a 18; 11:00Z é 08h em Brasília; 21:59Z é 18h; 22:00Z (19h) e 10:59Z (07h) ficam de fora", async () => {
    const { m } = await runInteligencia({
      current: flow(["2026-11-03T11:00:00Z", "2026-11-03T11:30:00Z", "2026-11-03T21:59:00Z", "2026-11-03T22:00:00Z", "2026-11-03T10:59:00Z"]),
    });
    assert.deepEqual(m.hourlyFlow.map((h) => h.hour), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    assert.equal(m.hourlyFlow[0].label, "08:00");
    assert.equal(m.hourlyFlow[0].checkinCount, 2);
    assert.equal(m.hourlyFlow[10].checkinCount, 1);
    assert.equal(m.hourlyFlow.reduce((s, h) => s + h.checkinCount, 0), 3);
  });

  it("marca o pico (isPeak) e devolve o rótulo da hora de pico", async () => {
    const { m } = await runInteligencia({ current: flow(["2026-11-03T15:00:00Z", "2026-11-04T15:10:00Z", "2026-11-05T15:20:00Z", "2026-11-05T11:00:00Z"]) });
    assert.equal(m.peakHourLabel, "12:00");
    assert.deepEqual(m.hourlyFlow.filter((h) => h.isPeak).map((h) => h.hour), [12]);
  });

  it("empate no pico fica com a hora mais cedo", async () => {
    const { m } = await runInteligencia({ current: flow(["2026-11-03T14:00:00Z", "2026-11-03T11:00:00Z"]) });
    assert.equal(m.peakHourLabel, "08:00");
    assert.deepEqual(m.hourlyFlow.filter((h) => h.isPeak).map((h) => h.hour), [8]);
  });

  it("sem check-ins: ninguém é pico e o rótulo padrão é 08:00; agendamento sem check-in não conta", async () => {
    const { m } = await runInteligencia({ current: [cur("x", "agendada", "2026-11-03T15:00:00Z")] });
    assert.equal(m.peakHourLabel, "08:00");
    assert.equal(m.hourlyFlow.some((h) => h.isPeak), false);
  });
});

describe("salas em tempo real", () => {
  const room = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `Sala ${id}`, capacity: 1, specialty_id: null, is_evaluation_room: false, ...over });
  const liveAppt = (id: string, roomId: string | null) => ({ id, room_id: roomId, starts_at: NOW, ends_at: NOW, status: "agendada", patient_id: `p${id}` });

  it("livre, movimentada ou lotada conforme pacientes ativos e capacidade; capacidade ausente vale 1", async () => {
    const { m } = await runInteligencia({
      rooms: [room("r1", { capacity: 2 }), room("r2", { capacity: null }), room("r3"), room("r4", { capacity: 3, is_evaluation_room: true })],
      live: [liveAppt("1", "r1"), liveAppt("2", "r1"), liveAppt("3", "r2"), liveAppt("4", "r4"), liveAppt("5", null)],
    });
    assert.deepEqual(
      m.liveRooms.map((r) => [r.roomId, r.activePatientsCount, r.capacity, r.occupancyStatus, r.isEvaluationRoom]),
      [
        ["r1", 2, 2, "lotada", false],
        ["r2", 1, 1, "lotada", false],
        ["r4", 1, 3, "movimentada", true],
        ["r3", 0, 1, "livre", false],
      ],
    );
  });

  it("mostra no máximo 8 salas, as mais ocupadas primeiro (empate mantém a ordem original)", async () => {
    const rooms = Array.from({ length: 10 }, (_, i) => room(`r${i}`));
    const { m } = await runInteligencia({ rooms, live: [liveAppt("1", "r9")] });
    assert.equal(m.liveRooms.length, 8);
    assert.equal(m.liveRooms[0].roomId, "r9");
    assert.deepEqual(m.liveRooms.slice(1).map((r) => r.roomId), ["r0", "r1", "r2", "r3", "r4", "r5", "r6"]);
  });
});

describe("novos pacientes via WhatsApp", () => {
  it("cohort = pacientes com check-in e 1º check-in no período; origem WhatsApp por lista fixa ou por regex whats|zap", async () => {
    const mk = (id: string, source: string | null, when = "2026-11-03T12:00:00Z") => checkedIn(id, when, { entry_source: source });
    const list = [
      mk("p1", "chatbot_whatsapp"),
      mk("p2", "acolhimento_plano_saude"),
      mk("p3", "WhatsApp_manual"),
      mk("p4", "ZAP"),
      mk("p5", "recepcao"),
      mk("p6", null),
      mk("p7", "chatbot_whatsapp", "2026-10-05T12:00:00Z"),
    ];
    const { m } = await runInteligencia({
      patients: [...list.map((x) => x.patient), patient("lead", { entry_source: "chatbot_whatsapp" })],
      history: [...list.map((x) => x.history), hist("lead", "agendada")],
    });
    assert.deepEqual(m.whatsappStat, { totalFirstAppointments: 6, whatsappCount: 4, whatsappPct: 67 });
  });

  it("sem pacientes novos: tudo zero", async () => {
    const { m } = await runInteligencia({});
    assert.deepEqual(m.whatsappStat, { totalFirstAppointments: 0, whatsappCount: 0, whatsappPct: 0 });
  });
});

describe("pacientes ativos e equipe", () => {
  it("PINADO: ativo = fez check-in e não está em alta/evadido/inativo/desligado (pausado e interessado com check-in contam; difere da definição ativo+avaliação do operacional)", async () => {
    const list = ["ativo", "pausado", "interessado", "avaliacao", "alta", "evadido", "inativo", "desligado"].map((status, i) => checkedIn(`p${i}`, "2026-11-03T12:00:00Z", { status }));
    const lead = patient("lead", { status: "ativo" });
    const { m } = await runInteligencia({
      patients: [...list.map((x) => x.patient), lead],
      history: [...list.map((x) => x.history), hist("lead", "agendada")],
    });
    assert.equal(m.pacientesAtivos, 4);
  });

  it("equipe = terapeutas ativos e visíveis devolvidos pela consulta", async () => {
    const { m, calls } = await runInteligencia({ therapists: [{ id: "t1", full_name: "A" }, { id: "t2", full_name: "B" }] });
    assert.equal(m.equipeCount, 2);
    const c = findCall(calls, "profiles");
    assert.equal(filterVal(c, "eq", "role"), "terapeuta");
    assert.equal(filterVal(c, "eq", "hidden_in_app"), false);
    assert.equal(filterVal(c, "eq", "active"), true);
  });
});

describe("histórico de check-ins paginado e caminhos de erro", () => {
  const HISTORY = selectHas("patient_id, status, checkin_at");

  it("pagina de 1000 em 1000 ordenando por id até uma página incompleta; check-in na 2ª página conta", async () => {
    const late = checkedIn("late", "2026-11-03T12:00:00Z");
    const { m, calls } = await runInteligencia({
      patients: [late.patient],
      history: (c) => ({
        data: c.range![0] === 0 ? Array.from({ length: 1000 }, (_, i) => hist(`h${i}`, "agendada")) : [late.history],
      }),
    });
    const pages = calls.filter((c) => c.table === "appointments" && HISTORY(c));
    assert.deepEqual(pages.map((c) => c.range), [[0, 999], [1000, 1999]]);
    assert.deepEqual(pages[0].order, [{ col: "id", ascending: true }]);
    assert.equal(m.pacientesAtivos, 1);
  });

  it("página incompleta na primeira chamada para ali (1 consulta só)", async () => {
    const { calls } = await runInteligencia({ history: [hist("a", "agendada")] });
    assert.equal(calls.filter((c) => c.table === "appointments" && HISTORY(c)).length, 1);
  });

  it("erro na consulta do histórico: mantém o que já tinha (nada), então todo cadastro vira lead e pacientesAtivos = 0", async () => {
    const a = checkedIn("a");
    const { m } = await runInteligencia({
      patients: [a.patient],
      history: () => ({ data: null, error: { message: "boom" } }),
    });
    assert.equal(m.pacientesAtivos, 0);
    assert.equal(m.leads.total, 1);
  });

  it("PINADO: se todas as consultas falharem a função NÃO lança erro; devolve zeros e listas vazias (o gestor vê painel vazio sem aviso)", async () => {
    const { m } = await runInteligencia({ allError: true });
    assert.equal(m.totalAppointments, 0);
    assert.equal(m.scheduledAppointments, 0);
    assert.equal(m.growthPct, 0);
    assert.equal(m.pacientesAtivos, 0);
    assert.equal(m.equipeCount, 0);
    assert.equal(m.valorTotalCobrancas, 0);
    assert.equal(m.horasEconomizadas, 0);
    assert.deepEqual(m.statusDonut, []);
    assert.deepEqual(m.roomRanking, []);
    assert.deepEqual(m.liveRooms, []);
    assert.deepEqual(m.guiasAutorizadas, []);
    assert.deepEqual(m.plrTrend, { months: [], rows: [] });
    assert.deepEqual(m.leads, { total: 0, scheduledNoCheckin: 0, noSchedule: 0, newInPeriod: 0, newInPrevPeriod: 0 });
    assert.equal(m.hourlyFlow.length, 11);
  });
});
