process.env.TZ = "UTC";

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, filterVal, type Rule } from "./helpers/gestor-metricas-supabase.ts";
import { freeze } from "./helpers/gestor-metricas-inteligencia.ts";

// Testes de caracterização de app/gestor/inteligencia/data-quadros.ts:
// produtividade da equipe (SLA de evolução em 24h, cancelamento tardio, disponibilidade),
// tendência do PLR (metas × fechamento mensal) e funil de onboarding.

afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

const quadros = () => import("@/app/gestor/inteligencia/data-quadros");

type A = { id: string; status: string; starts_at: string; ends_at: string; therapist_id: string; cancelled_at: string | null; checkin_at: string | null };
const a = (id: string, status: string, therapist = "t1", over: Partial<A> = {}): A => ({
  id,
  status,
  starts_at: "2026-11-10T10:00:00Z",
  ends_at: "2026-11-10T11:00:00Z",
  therapist_id: therapist,
  cancelled_at: null,
  checkin_at: null,
  ...over,
});

describe("getTeamProductivity", () => {
  const T = [{ id: "t1", full_name: "Ana" }, { id: "t2", full_name: "Bia" }];

  async function team(appointments: A[], opts: { notes?: Record<string, unknown>[]; availability?: Record<string, unknown>[]; therapists?: typeof T } = {}) {
    const { getTeamProductivity } = await quadros();
    const rules: Rule[] = [
      { table: "session_notes", result: { data: opts.notes ?? [] } },
      { table: "professional_availability", result: { data: opts.availability ?? [] } },
    ];
    const fake = createFakeSupabase(rules);
    const r = await getTeamProductivity(fake.supabase, "clinic-1", appointments, opts.therapists ?? T, "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
    return { r, calls: fake.calls };
  }

  it("sem terapeutas devolve vazio sem consultar o banco", async () => {
    const { r, calls } = await team([a("1", "realizada")], { therapists: [] });
    assert.deepEqual(r, { rows: [], avgUtilizationPct: null, avgNote24hPct: null });
    assert.equal(calls.length, 0);
  });

  it("evolução em 24h: nota até 24h depois do fim conta (limite inclusivo); mais antiga da sessão vale; sem nota = fora; 1 casa decimal", async () => {
    const apps = [a("1", "realizada"), a("2", "realizada"), a("3", "realizada")];
    const { r } = await team(apps, {
      notes: [
        { appointment_id: "1", created_at_server: "2026-11-11T11:00:00.000Z" },
        { appointment_id: "2", created_at_server: "2026-11-11T11:00:00.001Z" },
        { appointment_id: "2", created_at_server: "2026-11-12T11:00:00Z" },
      ],
    });
    const ana = r.rows.find((x) => x.therapistId === "t1")!;
    assert.equal(ana.note24hRatePct, 33.3);
    assert.equal(ana.realized, 3);
  });

  it("nota mais antiga dentro do prazo salva a sessão mesmo havendo nota tardia", async () => {
    const { r } = await team([a("1", "realizada")], {
      notes: [
        { appointment_id: "1", created_at_server: "2026-11-20T11:00:00Z" },
        { appointment_id: "1", created_at_server: "2026-11-10T12:00:00Z" },
      ],
    });
    assert.equal(r.rows[0].note24hRatePct, 100);
  });

  it("consulta notas só das sessões realizadas, em blocos de 200", async () => {
    const apps = Array.from({ length: 450 }, (_, i) => a(`r${i}`, "realizada"));
    apps.push(a("x", "agendada"));
    const { calls } = await team(apps);
    const chunks = calls.filter((c) => c.table === "session_notes").map((c) => (filterVal(c, "in", "appointment_id") as string[]).length);
    assert.deepEqual(chunks, [200, 200, 50]);
  });

  it("sem sessões realizadas a taxa é null e não entra na média", async () => {
    const { r } = await team([a("1", "realizada", "t1"), a("2", "agendada", "t2")], { notes: [{ appointment_id: "1", created_at_server: "2026-11-10T12:00:00Z" }] });
    const bia = r.rows.find((x) => x.therapistId === "t2")!;
    assert.equal(bia.note24hRatePct, null);
    assert.equal(r.avgNote24hPct, 100);
  });

  it("faltas e cancelamento tardio: só cancelada_terapeuta com menos de 24h de aviso conta; taxa = tardios / (realizadas + faltas)", async () => {
    const apps = [
      a("1", "realizada"),
      a("2", "realizada"),
      a("3", "falta_familia"),
      a("4", "falta_familia"),
      a("5", "cancelada_terapeuta", "t1", { cancelled_at: "2026-11-09T11:00:01Z" }), // 22h59 antes: tardio
      a("6", "cancelada_terapeuta", "t1", { cancelled_at: "2026-11-09T10:00:00Z" }), // exatamente 24h: não é tardio
      a("7", "cancelada_terapeuta", "t1", { cancelled_at: null }), // sem data: não é tardio, mas conta como cancelada
      a("8", "cancelada_familia", "t1", { cancelled_at: "2026-11-10T09:00:00Z" }),
    ];
    const { r } = await team(apps);
    const ana = r.rows.find((x) => x.therapistId === "t1")!;
    assert.equal(ana.noShows, 2);
    assert.equal(ana.cancelledByTherapist, 3);
    assert.equal(ana.therapistCancelRatePct, 25); // 1 tardio / 4
  });

  it("sem sessões na base da taxa (nem realizada nem falta) a taxa de cancelamento é null", async () => {
    const { r } = await team([a("1", "cancelada_terapeuta", "t1", { cancelled_at: "2026-11-10T09:00:00Z" })]);
    assert.equal(r.rows[0].therapistCancelRatePct, null);
  });

  it("horas realizadas somam só realizadas, 1 casa decimal; utilização = realizadas / disponibilidade do período (ocorrências dos dias da semana)", async () => {
    // PINADO: o período [01/11 00:00Z, 01/12 00:00Z) vira as datas civis de Brasília 31/10..30/11 (fim exclusivo),
    // então as segundas contadas são 2, 9, 16, 23 (4): a segunda 30/11 fica de fora. 08:00-12:00 = 4h × 4 = 16h.
    const apps = [
      a("1", "realizada", "t1", { ends_at: "2026-11-10T12:30:00Z" }), // 2,5h
      a("2", "realizada", "t1", { ends_at: "2026-11-10T11:00:00Z" }), // 1h
      a("3", "falta_familia", "t1", { ends_at: "2026-11-10T14:00:00Z" }),
    ];
    const { r, calls } = await team(apps, { availability: [{ profile_id: "t1", day_of_week: 1, start_time: "08:00:00", end_time: "12:00:00" }] });
    const ana = r.rows.find((x) => x.therapistId === "t1")!;
    assert.equal(ana.realizedHours, 3.5);
    assert.equal(ana.availableHours, 16);
    assert.equal(ana.utilizationPct, 21.9);
    const av = calls.find((c) => c.table === "professional_availability")!;
    assert.equal(filterVal(av, "eq", "clinic_id"), "clinic-1");
    assert.equal(filterVal(av, "eq", "active"), true);
    assert.deepEqual(filterVal(av, "in", "profile_id"), ["t1", "t2"]);
  });

  it("sem linhas de disponibilidade: availableHours e utilização null; com janela de duração negativa vira 0h e utilização null", async () => {
    const { r } = await team([a("1", "realizada")]);
    assert.equal(r.rows[0].availableHours, null);
    assert.equal(r.rows[0].utilizationPct, null);
    const neg = await team([a("1", "realizada")], { availability: [{ profile_id: "t1", day_of_week: 2, start_time: "12:00", end_time: "08:00" }] });
    const ana = neg.r.rows.find((x) => x.therapistId === "t1")!;
    assert.equal(ana.availableHours, 0);
    assert.equal(ana.utilizationPct, null);
  });

  it("PINADO: sábado conta 5 vezes em nov/2026 (31/10 entra na janela por causa da conversão de fuso do início) e a segunda 30/11 não", async () => {
    const { r } = await team([], {
      availability: [
        { profile_id: "t1", day_of_week: 6, start_time: "08:00", end_time: "10:00" },
        { profile_id: "t2", day_of_week: 1, start_time: "08:00", end_time: "10:00" },
      ],
    });
    assert.equal(r.rows.find((x) => x.therapistId === "t1")!.availableHours, 10); // 2h × 5 sábados
    assert.equal(r.rows.find((x) => x.therapistId === "t2")!.availableHours, 8); // 2h × 4 segundas
  });

  it("disponibilidade em dia da semana é multiplicada pelas ocorrências do período (domingo = 4 em nov/2026) e soma várias janelas", async () => {
    const { r } = await team([], {
      availability: [
        { profile_id: "t1", day_of_week: 0, start_time: "08:00", end_time: "09:30" },
        { profile_id: "t1", day_of_week: 3, start_time: "14:00", end_time: "16:00" },
      ],
    });
    // domingos nov/2026: 1,8,15,22,29 = 5 → 1,5h × 5 = 7,5 ; quartas: 4,11,18,25 = 4 → 2h × 4 = 8
    assert.equal(r.rows.find((x) => x.therapistId === "t1")!.availableHours, 15.5);
  });

  it("ordena por mais realizadas; médias ignoram terapeutas sem dado e arredondam a 1 casa", async () => {
    const apps = [a("1", "realizada", "t2"), a("2", "realizada", "t2"), a("3", "realizada", "t1")];
    const { r } = await team(apps, {
      notes: [{ appointment_id: "1", created_at_server: "2026-11-10T12:00:00Z" }, { appointment_id: "3", created_at_server: "2026-11-10T12:00:00Z" }],
    });
    assert.deepEqual(r.rows.map((x) => x.therapistId), ["t2", "t1"]);
    assert.equal(r.avgNote24hPct, 75); // (50 + 100) / 2
    assert.equal(r.avgUtilizationPct, null);
  });

  it("média de utilização entre quem tem disponibilidade", async () => {
    const apps = [a("1", "realizada", "t1", { ends_at: "2026-11-10T12:00:00Z" })];
    const { r } = await team(apps, {
      availability: [
        { profile_id: "t1", day_of_week: 1, start_time: "08:00", end_time: "12:00" },
        { profile_id: "t2", day_of_week: 1, start_time: "08:00", end_time: "12:00" },
      ],
    });
    assert.equal(r.rows.find((x) => x.therapistId === "t1")!.utilizationPct, 12.5); // 2h / 16h
    assert.equal(r.avgUtilizationPct, 6.3); // (12,5 + 0) / 2 = 6,25 arredondado
  });
});

describe("getPlrTrend", () => {
  const targets = [
    { role: "recepcao", metric_key: "intake_complete_rate", target_value: 95 },
    { role: "faturamento", metric_key: "glosa_rate", target_value: 4 },
    { role: "supervisor", metric_key: "queue_days", target_value: 5 },
  ];

  async function trend(t: Record<string, unknown>[], snaps: Record<string, unknown>[] = [], months?: number) {
    freeze();
    const { getPlrTrend } = await quadros();
    const fake = createFakeSupabase([
      { table: "targets", result: { data: t } },
      { table: "metric_snapshots", result: { data: snaps } },
    ]);
    const r = await getPlrTrend(fake.supabase, "clinic-1", months);
    return { r, calls: fake.calls };
  }

  it("sem metas cadastradas devolve vazio e não consulta snapshots", async () => {
    const { r, calls } = await trend([]);
    assert.deepEqual(r, { months: [], rows: [] });
    assert.equal(calls.some((c) => c.table === "metric_snapshots"), false);
  });

  it("gera os 6 últimos meses (UTC) terminando no mês corrente e consulta snapshots da clínica desde o 1º mês", async () => {
    const { r, calls } = await trend(targets);
    assert.deepEqual(r.months.map((m) => m.periodStart), ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"]);
    assert.deepEqual(r.months.map((m) => m.label), ["jun", "jul", "ago", "set", "out", "nov"]);
    const s = calls.find((c) => c.table === "metric_snapshots")!;
    assert.equal(filterVal(s, "eq", "scope_type"), "clinica");
    assert.equal(filterVal(s, "eq", "scope_id"), "clinic-1");
    assert.equal(filterVal(s, "gte", "period_start"), "2026-06-01");
    assert.deepEqual(filterVal(s, "in", "metric_key"), ["intake_complete_rate", "glosa_rate", "queue_days"]);
  });

  it("meta atingida por direção: 'min' (piso) >=; 'max' (teto) <=; pct compara contra meta/100; dias contra a meta crua; sem snapshot = null", async () => {
    const { r } = await trend(targets, [
      { metric_key: "intake_complete_rate", period_start: "2026-11-01", value: "0.95" },
      { metric_key: "intake_complete_rate", period_start: "2026-10-01", value: 0.9499 },
      { metric_key: "glosa_rate", period_start: "2026-11-01", value: 0.04 },
      { metric_key: "glosa_rate", period_start: "2026-10-01", value: 0.0401 },
      { metric_key: "queue_days", period_start: "2026-11-01", value: 5 },
      { metric_key: "queue_days", period_start: "2026-10-01", value: 6 },
    ]);
    const pt = (key: string, label: string) => r.rows.find((x) => x.metricKey === key)!.points.find((p) => p.periodLabel === label)!;
    assert.deepEqual([pt("intake_complete_rate", "nov").met, pt("intake_complete_rate", "out").met, pt("intake_complete_rate", "set").met], [true, false, null]);
    assert.deepEqual([pt("glosa_rate", "nov").met, pt("glosa_rate", "out").met], [true, false]);
    assert.deepEqual([pt("queue_days", "nov").met, pt("queue_days", "out").met], [true, false]);
    assert.equal(pt("intake_complete_rate", "nov").value, 0.95);
  });

  it("linhas trazem cargo legível, rótulo do catálogo, unidade, direção e meta; métrica desconhecida usa a chave e pct/min", async () => {
    const { r } = await trend([...targets, { role: "recepcao", metric_key: "foo_bar", target_value: 10 }, { role: "papel_novo", metric_key: "x", target_value: 1 }]);
    const row = (k: string) => r.rows.find((x) => x.metricKey === k)!;
    assert.deepEqual(
      { role: row("glosa_rate").role, label: row("glosa_rate").metricLabel, unit: row("glosa_rate").unit, dir: row("glosa_rate").direction, target: row("glosa_rate").targetValue },
      { role: "Faturamento", label: "Glosa sobre faturado", unit: "pct", dir: "max", target: 4 },
    );
    assert.equal(row("queue_days").unit, "dias");
    assert.equal(row("queue_days").role, "Coordenação");
    assert.equal(row("foo_bar").metricLabel, "foo_bar");
    assert.equal(row("foo_bar").direction, "min");
    assert.equal(row("x").role, "papel_novo");
  });

  it("PINADO: metas duplicadas de (cargo, métrica) mantêm só a primeira da lista", async () => {
    const { r } = await trend([
      { role: "recepcao", metric_key: "intake_complete_rate", target_value: 95 },
      { role: "recepcao", metric_key: "intake_complete_rate", target_value: 50 },
    ]);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].targetValue, 95);
  });

  it("respeita o número de meses pedido; vira o ano corretamente", async () => {
    const { r } = await trend(targets, [], 3);
    assert.deepEqual(r.months.map((m) => m.periodStart), ["2026-09-01", "2026-10-01", "2026-11-01"]);
  });
});

describe("getOnboardingFunnel", () => {
  type P = { id: string; status: string; created_at: string; first_contact_at: string | null; evaluated_at: string | null; first_session_at: string | null };
  const p = (id: string, over: Partial<P> = {}): P => ({ id, status: "interessado", created_at: "2026-11-02T00:00:00.000Z", first_contact_at: null, evaluated_at: null, first_session_at: null, ...over });
  const index = (checked: Record<string, string>, scheduled: string[] = []) => ({
    checkedIn: new Set(Object.keys(checked)),
    first: new Map(Object.entries(checked)),
    scheduled: new Set(scheduled),
  });

  async function funnel(patients: P[], checked: Record<string, string>, scheduled: string[], auths: { first?: Record<string, unknown>[]; active?: Record<string, unknown>[] } = {}) {
    freeze();
    const { getOnboardingFunnel } = await quadros();
    const idx = index(checked, scheduled);
    const fake = createFakeSupabase([
      { table: "authorizations", when: (c) => (c.select ?? "").startsWith("created_at"), result: { data: auths.first ?? [] } },
      { table: "authorizations", when: (c) => !(c.select ?? "").startsWith("created_at"), result: { data: auths.active ?? [] } },
    ]);
    const r = await getOnboardingFunnel(
      fake.supabase,
      "clinic-1",
      "2026-11-01T00:00:00.000Z",
      "2026-12-01T00:00:00.000Z",
      patients,
      { checkedInIds: idx.checkedIn, firstCheckinAt: idx.first, scheduledIds: idx.scheduled },
    );
    return { r, calls: fake.calls };
  }

  it("sem pacientes não consulta autorizações; estágios zerados", async () => {
    const { r, calls } = await funnel([], {}, []);
    assert.equal(calls.length, 0);
    assert.deepEqual(r.stages.map((s) => [s.key, s.count, s.avgDaysFromPrev, s.samples]), [
      ["interessado", 0, null, 0],
      ["avaliacao", 0, null, 0],
      ["guia", 0, null, 0],
      ["grade", 0, null, 0],
    ]);
    assert.deepEqual(r.pipelineNow, { interessados: 0, awaitingEvaluation: 0, evaluatedNoGuide: 0, authorizedNoGrid: 0, stuck3d: 0 });
  });

  it("estágios do período: leads = criados; avaliados = 1º check-in; guia = 1ª autorização; grade = 1ª sessão; tempos médios em dias", async () => {
    const patients = [
      p("a", { created_at: "2026-11-02T00:00:00Z", first_contact_at: "2026-11-01T00:00:00Z", first_session_at: "2026-11-20T00:00:00Z" }),
      p("b", { created_at: "2026-11-03T00:00:00Z" }),
      p("old", { created_at: "2026-09-01T00:00:00Z" }),
    ];
    const { r } = await funnel(
      patients,
      { a: "2026-11-05T00:00:00.000Z", b: "2026-11-07T00:00:00.000Z" },
      [],
      {
        first: [
          { created_at: "2026-11-10T00:00:00.000Z", patient_insurance: { patient_id: "a" } },
          { created_at: "2026-11-15T00:00:00.000Z", patient_insurance: [{ patient_id: "a" }] }, // a 1ª (mais antiga) vale
        ],
      },
    );
    const by = Object.fromEntries(r.stages.map((s) => [s.key, s]));
    assert.equal(by.interessado.count, 2);
    assert.equal(by.avaliacao.count, 2);
    assert.equal(by.guia.count, 1);
    assert.equal(by.grade.count, 1);
    // contato→avaliação: a = 4 dias (do first_contact), b = 4 dias (do created_at)
    assert.deepEqual([by.avaliacao.avgDaysFromPrev, by.avaliacao.samples], [4, 2]);
    assert.deepEqual([by.guia.avgDaysFromPrev, by.guia.samples], [5, 1]); // 05/11 → 10/11
    assert.deepEqual([by.grade.avgDaysFromPrev, by.grade.samples], [10, 1]); // 10/11 → 20/11
  });

  it("pipeline atual: lead com agendamento aguarda avaliação, lead sem agendamento é interessado; paciente com guia ativa sem grade; sem guia = avaliado sem guia; travado há 3+ dias", async () => {
    const patients = [
      p("lead1"),
      p("lead2"),
      p("pac1", { status: "avaliacao" }),
      p("pac2", { status: "avaliacao" }),
      p("pac3", { status: "avaliacao" }),
      p("ativo", { status: "ativo" }),
      p("alta", { status: "alta" }),
      p("grade", { status: "avaliacao", first_session_at: "2026-11-01T00:00:00Z" }),
    ];
    const { r } = await funnel(
      patients,
      {
        pac1: "2026-11-10T00:00:00.000Z", // 8 dias: travado
        pac2: "2026-11-16T00:00:00.000Z", // 2 dias
        pac3: "2026-11-15T15:00:00.000Z", // exatamente 3 dias: travado
        ativo: "2026-11-01T00:00:00.000Z",
      },
      ["lead1"],
      { active: [{ patient_insurance: { patient_id: "pac1" } }, { patient_insurance: [{ patient_id: "pac2" }] }] },
    );
    assert.deepEqual(r.pipelineNow, { interessados: 1, awaitingEvaluation: 1, evaluatedNoGuide: 1, authorizedNoGrid: 2, stuck3d: 2 });
  });
});

describe("buildBotAttendanceStat", () => {
  const row = (handled_by: string, humano_resposta_min_uteis: number | null = null) => ({ handled_by, humano_resposta_min_uteis });

  it("calcula % só robô sobre todos e a mediana da espera humana, com o período anterior", async () => {
    const { buildBotAttendanceStat } = await import("@/app/gestor/inteligencia/quadros-operacao");
    const stat = buildBotAttendanceStat(
      [row("bot"), row("bot"), row("sem_resposta"), row("misto", 600), row("humano", 4), row("misto", 10)],
      [row("bot"), row("humano", 10), row("misto", 21)],
    );
    assert.equal(stat.botPct, 33);
    assert.equal(stat.prevBotPct, 33);
    assert.equal(stat.humanMedianMin, 10);
    assert.equal(stat.prevHumanMedianMin, 16);
    assert.equal(stat.humanSamples, 3);
  });

  it("sem atendimentos, não inventa número", async () => {
    const { buildBotAttendanceStat } = await import("@/app/gestor/inteligencia/quadros-operacao");
    const stat = buildBotAttendanceStat([], []);
    assert.equal(stat.botPct, null);
    assert.equal(stat.humanMedianMin, null);
  });
});
