process.env.TZ = "UTC";

import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createFakeSupabase, filterVal, hasFilter, type Rule } from "./helpers/gestor-metricas-supabase.ts";

// Testes de caracterização de app/gestor/data.ts (mês corrente, PLR do dashboard,
// histórico fechado, progressão de faixa). Travam o que o código faz HOJE.

const NOW = "2026-11-18T15:00:00.000Z";

function freeze(iso = NOW) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
}

afterEach(() => {
  mock.timers.reset();
  mock.reset();
});

const mod = () => import("@/app/gestor/data");

describe("currentMonthRange e hoursBetween", () => {
  it("devolve o mês corrente em UTC, com competência no dia 1", async () => {
    freeze();
    const { currentMonthRange } = await mod();
    assert.deepEqual(currentMonthRange(), {
      startISO: "2026-11-01T00:00:00.000Z",
      endISO: "2026-12-01T00:00:00.000Z",
      competenceMonth: "2026-11-01",
    });
  });

  it("PINADO: o mês vira em UTC, não no horário de Brasília (31/11 22:00 BRT já é dezembro)", async () => {
    freeze("2026-12-01T01:00:00.000Z"); // 30/11 22:00 em Brasília
    const { currentMonthRange } = await mod();
    assert.equal(currentMonthRange().competenceMonth, "2026-12-01");
  });

  it("vira o ano em dezembro", async () => {
    freeze("2026-12-15T12:00:00.000Z");
    const { currentMonthRange } = await mod();
    const r = currentMonthRange();
    assert.equal(r.startISO, "2026-12-01T00:00:00.000Z");
    assert.equal(r.endISO, "2027-01-01T00:00:00.000Z");
  });

  it("hoursBetween devolve horas fracionadas e negativas quando o fim vem antes do início", async () => {
    const { hoursBetween } = await import("@/lib/metric-compute");
    assert.equal(hoursBetween("2026-11-10T10:00:00Z", "2026-11-10T11:30:00Z"), 1.5);
    assert.equal(hoursBetween("2026-11-10T11:00:00Z", "2026-11-10T10:00:00Z"), -1);
  });
});

type Appt = { status: string; starts_at: string; ends_at: string };

function hourAppts(realizadas: number, faltas: number, canceladas = 0): Appt[] {
  const mk = (status: string, i: number): Appt => ({
    status,
    starts_at: `2026-11-${String(2 + (i % 20)).padStart(2, "0")}T10:00:00Z`,
    ends_at: `2026-11-${String(2 + (i % 20)).padStart(2, "0")}T11:00:00Z`,
  });
  return [
    ...Array.from({ length: realizadas }, (_, i) => mk("realizada", i)),
    ...Array.from({ length: faltas }, (_, i) => mk("falta_familia", i)),
    ...Array.from({ length: canceladas }, (_, i) => mk("cancelada_familia", i)),
  ];
}

function intakeCohort(complete: number, total: number) {
  const patients = Array.from({ length: total }, (_, i) => ({ id: `p${i}`, first_session_at: "2026-11-10T12:00:00Z" }));
  const docs: { patient_id: string; category: string; uploaded_at: string }[] = [];
  for (let i = 0; i < complete; i++) {
    for (const category of ["pedido_medico", "documento_responsavel", "contrato"]) {
      docs.push({ patient_id: `p${i}`, category, uploaded_at: "2026-11-09T12:00:00Z" });
    }
  }
  return { patients, docs };
}

type BonusScenario = {
  appts?: Appt[];
  insurers?: { id: string }[];
  periods?: { id: string }[];
  items?: { amount: number | string; status: string }[];
  cohort?: ReturnType<typeof intakeCohort>;
  insurances?: { patient_id: string; is_private: boolean }[];
  ruleSets?: Record<string, unknown>[];
  ruleItems?: Record<string, unknown>[];
  snapshots?: { value: number }[];
  occupancySnapshotApps?: Appt[];
};

function bonusRules(s: BonusScenario): Rule[] {
  const cohort = s.cohort ?? { patients: [], docs: [] };
  return [
    { table: "appointments", result: { data: s.appts ?? [] } },
    { table: "insurers", result: { data: s.insurers ?? [] } },
    { table: "billing_periods", result: { data: s.periods ?? [] } },
    { table: "billing_items", result: { data: s.items ?? [] } },
    { table: "patients", result: { data: cohort.patients } },
    { table: "documents", result: { data: cohort.docs } },
    { table: "patient_insurance", result: { data: s.insurances ?? [] } },
    { table: "bonus_rule_sets", result: { data: s.ruleSets ?? [] } },
    { table: "bonus_rule_set_items", result: { data: s.ruleItems ?? [] } },
    { table: "metric_snapshots", result: { data: s.snapshots ?? [] } },
  ];
}

async function bonusRows(s: BonusScenario) {
  freeze();
  const { getBonusRows } = await mod();
  const fake = createFakeSupabase(bonusRules(s));
  const rows = await getBonusRows(fake.supabase, "clinic-1");
  return { rows, calls: fake.calls };
}

describe("getBonusRows: linhas padrão (sem vigência configurada)", () => {
  it("devolve as 3 linhas na ordem recepção, coordenação, faturamento com pesos 20/30/25 e só faturamento eliminatório", async () => {
    const { rows } = await bonusRows({ cohort: intakeCohort(5, 5) });
    assert.deepEqual(
      rows.map((r) => [r.role, r.weightPct, r.isEliminatory]),
      [
        ["Recepção", 20, false],
        ["Coordenação clínica", 30, false],
        ["Faturamento", 25, true],
      ],
    );
    assert.equal(rows[0].metricLabel, "Cadastro completo antes da 1ª sessão ≥ 95%");
    assert.equal(rows[1].metricLabel, "Aproveitamento da agenda (horas realizadas ÷ agendadas) ≥ 85%");
    assert.equal(rows[2].metricLabel, "Glosa ≤ 4% do faturado");
  });

  it("lê agendamentos do mês corrente da clínica (gte início, lt fim)", async () => {
    const { calls } = await bonusRows({});
    const c = calls.find((x) => x.table === "appointments")!;
    assert.equal(filterVal(c, "eq", "patients.clinic_id"), "clinic-1");
    assert.equal(filterVal(c, "gte", "starts_at"), "2026-11-01T00:00:00.000Z");
    assert.equal(filterVal(c, "lt", "starts_at"), "2026-12-01T00:00:00.000Z");
  });

  it("recepção: 100% de cadastros completos atinge a meta; progresso 100; rótulo com 1 casa", async () => {
    const { rows } = await bonusRows({ cohort: intakeCohort(5, 5) });
    assert.equal(rows[0].status, "atingida");
    assert.equal(rows[0].progressPct, 100);
    assert.equal(rows[0].actualLabel, "100.0%");
  });

  it("recepção: 80% fica 'perto' (piso de 80% da meta de 95%), com progresso arredondado", async () => {
    const { rows } = await bonusRows({ cohort: intakeCohort(4, 5) });
    assert.equal(rows[0].status, "perto");
    assert.equal(rows[0].progressPct, 84);
    assert.equal(rows[0].actualLabel, "80.0%");
  });

  it("recepção: 60% fica 'abaixo'", async () => {
    const { rows } = await bonusRows({ cohort: intakeCohort(3, 5) });
    assert.equal(rows[0].status, "abaixo");
    assert.equal(rows[0].progressPct, 63);
  });

  it("recepção: sem paciente com 1ª sessão no mês vira 'sem_dado' com rótulo explicativo", async () => {
    const { rows } = await bonusRows({});
    assert.equal(rows[0].status, "sem_dado");
    assert.equal(rows[0].progressPct, 0);
    assert.equal(rows[0].actualLabel, "sem 1ª sessão no mês");
  });

  it("coordenação: aproveitamento = horas realizadas / (realizadas + faltas da família); cancelada não entra na conta", async () => {
    const { rows } = await bonusRows({ appts: hourAppts(17, 3, 40) });
    assert.equal(rows[1].status, "atingida");
    assert.equal(rows[1].actualLabel, "85.0%");
    assert.equal(rows[1].progressPct, 100);
  });

  it("coordenação: 70% fica 'perto' e 50% fica 'abaixo'", async () => {
    const perto = await bonusRows({ appts: hourAppts(7, 3) });
    assert.equal(perto.rows[1].status, "perto");
    assert.equal(perto.rows[1].progressPct, 82);
    const abaixo = await bonusRows({ appts: hourAppts(5, 5) });
    assert.equal(abaixo.rows[1].status, "abaixo");
    assert.equal(abaixo.rows[1].progressPct, 59);
  });

  it("coordenação: só canceladas (ou nenhuma sessão) vira 'sem_dado'", async () => {
    const { rows } = await bonusRows({ appts: hourAppts(0, 0, 4) });
    assert.equal(rows[1].status, "sem_dado");
    assert.equal(rows[1].actualLabel, "sem sessões no mês");
  });

  it("coordenação: pondera por duração (sessão de 2h pesa o dobro)", async () => {
    const appts: Appt[] = [
      { status: "realizada", starts_at: "2026-11-03T10:00:00Z", ends_at: "2026-11-03T11:00:00Z" },
      { status: "falta_familia", starts_at: "2026-11-04T10:00:00Z", ends_at: "2026-11-04T12:00:00Z" },
    ];
    const { rows } = await bonusRows({ appts });
    assert.equal(rows[1].actualLabel, "33.3%");
  });

  it("faturamento: glosa até 4% atinge; até 5% fica 'perto'; acima fica 'abaixo'", async () => {
    const base = { insurers: [{ id: "i1" }], periods: [{ id: "bp1" }] };
    const ok = await bonusRows({ ...base, items: [{ amount: 96, status: "pago" }, { amount: 4, status: "glosado" }] });
    assert.equal(ok.rows[2].status, "atingida");
    assert.equal(ok.rows[2].progressPct, 100);
    assert.equal(ok.rows[2].actualLabel, "4.0%");

    const perto = await bonusRows({ ...base, items: [{ amount: 95.5, status: "pago" }, { amount: 4.5, status: "glosado" }] });
    assert.equal(perto.rows[2].status, "perto");
    assert.equal(perto.rows[2].progressPct, 89);

    const abaixo = await bonusRows({ ...base, items: [{ amount: 90, status: "pago" }, { amount: 10, status: "glosado" }] });
    assert.equal(abaixo.rows[2].status, "abaixo");
    assert.equal(abaixo.rows[2].progressPct, 40);
  });

  it("faturamento: glosa zero atinge a meta com progresso 100 (divisão protegida por 0,0001)", async () => {
    const { rows } = await bonusRows({
      insurers: [{ id: "i1" }],
      periods: [{ id: "bp1" }],
      items: [{ amount: "50", status: "pago" }],
    });
    assert.equal(rows[2].status, "atingida");
    assert.equal(rows[2].progressPct, 100);
    assert.equal(rows[2].actualLabel, "0.0%");
  });

  it("faturamento: sem convênio, sem competência ou sem itens vira 'sem_dado' ('sem competência aberta')", async () => {
    const semConvenio = await bonusRows({});
    assert.equal(semConvenio.rows[2].status, "sem_dado");
    assert.equal(semConvenio.rows[2].actualLabel, "sem competência aberta");
    const semPeriodo = await bonusRows({ insurers: [{ id: "i1" }] });
    assert.equal(semPeriodo.rows[2].status, "sem_dado");
    const semItens = await bonusRows({ insurers: [{ id: "i1" }], periods: [{ id: "bp1" }] });
    assert.equal(semItens.rows[2].status, "sem_dado");
  });

  it("PINADO: a glosa do dashboard lê TODAS as competências (billing_periods sem filtro de mês), diferente de computeLiveMetric glosa_rate que filtra competence_month", async () => {
    const { calls } = await bonusRows({ insurers: [{ id: "i1" }], periods: [{ id: "bp1" }] });
    const periods = calls.find((c) => c.table === "billing_periods")!;
    assert.deepEqual(periods.filters.map((f) => f.op), ["in"]);
    assert.equal(hasFilter(periods, "gte", "competence_month"), false);
  });

  it("não consulta periodos de cobrança quando a clínica não tem convênio", async () => {
    const { calls } = await bonusRows({});
    assert.equal(calls.some((c) => c.table === "billing_periods"), false);
    assert.equal(calls.some((c) => c.table === "billing_items"), false);
  });
});

describe("getBonusRows: vigência ativa (bonus_rule_sets module plr)", () => {
  const ruleSet = (role: string, module = "plr", id = `rs-${role}`) => ({
    id,
    role,
    module,
    valid_from: "2026-01-01",
    valid_to: null,
    note: null,
    created_at: "2026-01-01T00:00:00Z",
    created_by: null,
    profiles: null,
  });

  it("substitui a linha padrão do cargo por uma linha por métrica, com peso, eliminatória e meta configurados", async () => {
    const { rows, calls } = await bonusRows({
      cohort: intakeCohort(5, 5),
      ruleSets: [ruleSet("recepcao")],
      ruleItems: [
        { rule_set_id: "rs-recepcao", metric_key: "intake_complete_rate", weight_pct: 40, target_value: 90, eliminatory: true },
        { rule_set_id: "rs-recepcao", metric_key: "metrica_inexistente", weight_pct: 10, target_value: 50, eliminatory: false },
      ],
    });
    const rec = rows.filter((r) => r.role === "Recepção");
    assert.equal(rec.length, 2);
    assert.deepEqual(
      { label: rec[0].metricLabel, w: rec[0].weightPct, e: rec[0].isEliminatory, s: rec[0].status, a: rec[0].actualLabel },
      { label: "Cadastro completo antes da 1ª sessão", w: 40, e: true, s: "atingida", a: "100.0%" },
    );
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map((r) => r.role), ["Recepção", "Recepção", "Coordenação clínica", "Faturamento"]);
    const rsCall = calls.find((c) => c.table === "bonus_rule_sets")!;
    assert.equal(filterVal(rsCall, "eq", "clinic_id"), "clinic-1");
    assert.equal(hasFilter(rsCall, "is", "valid_to"), true);
  });

  it("métrica fora do catálogo: rótulo é a chave, unidade pct (meta/100), direção 'min' e sem dado no período", async () => {
    const { rows } = await bonusRows({
      ruleSets: [ruleSet("recepcao")],
      ruleItems: [{ rule_set_id: "rs-recepcao", metric_key: "metrica_inexistente", weight_pct: 10, target_value: 50, eliminatory: false }],
    });
    const r = rows[0];
    assert.equal(r.metricLabel, "metrica_inexistente");
    assert.equal(r.status, "sem_dado");
    assert.equal(r.actualLabel, "sem dado no período");
    assert.equal(r.progressPct, 0);
  });

  it("métrica não computável ao vivo usa a média dos snapshots fechados do período da clínica", async () => {
    const { rows, calls } = await bonusRows({
      ruleSets: [ruleSet("recepcao")],
      ruleItems: [{ rule_set_id: "rs-recepcao", metric_key: "confirm_d1_rate", weight_pct: 20, target_value: 80, eliminatory: false }],
      snapshots: [{ value: 0.9 }, { value: 0.7 }],
    });
    assert.equal(rows[0].status, "atingida");
    assert.equal(rows[0].actualLabel, "80.0%");
    const snap = calls.find((c) => c.table === "metric_snapshots")!;
    assert.equal(filterVal(snap, "eq", "scope_type"), "clinica");
    assert.equal(filterVal(snap, "eq", "scope_id"), "clinic-1");
    assert.equal(filterVal(snap, "eq", "metric_key"), "confirm_d1_rate");
    assert.equal(filterVal(snap, "gte", "period_start"), "2026-11-01");
    assert.equal(filterVal(snap, "lt", "period_start"), "2026-12-01");
  });

  it("métrica em dias com direção 'max' compara contra a meta SEM dividir por 100", async () => {
    const { rows } = await bonusRows({
      ruleSets: [ruleSet("supervisor")],
      ruleItems: [{ rule_set_id: "rs-supervisor", metric_key: "queue_days", weight_pct: 30, target_value: 5, eliminatory: false }],
      snapshots: [{ value: 4 }],
    });
    assert.equal(rows[1].status, "atingida");
    assert.equal(rows[1].actualLabel, "4 dia(s)");
    assert.equal(rows[1].progressPct, 100);
  });

  it("métrica em dias estourada em até 25% fica 'perto'; acima disso 'abaixo'", async () => {
    const perto = await bonusRows({
      ruleSets: [ruleSet("supervisor")],
      ruleItems: [{ rule_set_id: "rs-supervisor", metric_key: "queue_days", weight_pct: 30, target_value: 8, eliminatory: false }],
      snapshots: [{ value: 10 }],
    });
    assert.equal(perto.rows[1].status, "perto");
    assert.equal(perto.rows[1].progressPct, 80);
    const abaixo = await bonusRows({
      ruleSets: [ruleSet("supervisor")],
      ruleItems: [{ rule_set_id: "rs-supervisor", metric_key: "queue_days", weight_pct: 30, target_value: 8, eliminatory: false }],
      snapshots: [{ value: 11 }],
    });
    assert.equal(abaixo.rows[1].status, "abaixo");
  });

  it("vigência com módulo diferente de plr é ignorada (mantém a linha padrão)", async () => {
    const { rows } = await bonusRows({
      cohort: intakeCohort(5, 5),
      ruleSets: [ruleSet("recepcao", "bonificacao")],
      ruleItems: [{ rule_set_id: "rs-recepcao", metric_key: "confirm_d1_rate", weight_pct: 20, target_value: 80, eliminatory: false }],
    });
    assert.equal(rows.length, 3);
    assert.equal(rows[0].metricLabel, "Cadastro completo antes da 1ª sessão ≥ 95%");
  });

  it("vigência sem itens mantém a linha padrão; cargo fora de recepção/supervisor/faturamento é ignorado", async () => {
    const { rows } = await bonusRows({
      ruleSets: [ruleSet("recepcao"), ruleSet("terapeuta")],
      ruleItems: [{ rule_set_id: "rs-terapeuta", metric_key: "note_24h_rate", weight_pct: 20, target_value: 98, eliminatory: false }],
    });
    assert.equal(rows.length, 3);
    assert.equal(rows[0].metricLabel, "Cadastro completo antes da 1ª sessão ≥ 95%");
  });
});

describe("getClosedMetricHistory", () => {
  async function history(data: unknown, months?: number) {
    freeze();
    const { getClosedMetricHistory } = await mod();
    const fake = createFakeSupabase([{ table: "metric_snapshots", result: { data } }]);
    const rows = await getClosedMetricHistory(fake.supabase, "clinic-1", months);
    return { rows, call: fake.calls[0] };
  }

  it("consulta snapshots da clínica, mais recentes primeiro, limitado a meses × 15 métricas (padrão 6 → 90)", async () => {
    const { call } = await history([]);
    assert.equal(filterVal(call, "eq", "scope_type"), "clinica");
    assert.equal(filterVal(call, "eq", "scope_id"), "clinic-1");
    assert.equal((filterVal(call, "in", "metric_key") as string[]).length, 15);
    assert.deepEqual(call.order, [{ col: "period_start", ascending: false }]);
    assert.equal(call.limit, 90);
  });

  it("respeita o parâmetro de meses no limite", async () => {
    const { call } = await history([], 3);
    assert.equal(call.limit, 45);
  });

  it("formata rótulo do período MM/AAAA, rótulo amigável e valor por unidade", async () => {
    const { rows } = await history([
      { metric_key: "no_show_rate", period_start: "2026-10-01", value: "0.125" },
      { metric_key: "queue_days", period_start: "2026-10-01", value: 11.6 },
      { metric_key: "first_response_min", period_start: "2026-09-01", value: 4.4 },
      { metric_key: "dso_days", period_start: "2026-09-01", value: 30 },
    ]);
    assert.deepEqual(rows, [
      { periodLabel: "10/2026", metricKey: "no_show_rate", metricLabel: "No-show (clínica)", valueLabel: "12.5%" },
      { periodLabel: "10/2026", metricKey: "queue_days", metricLabel: "Dias até 1ª sessão", valueLabel: "12 dia(s)" },
      { periodLabel: "09/2026", metricKey: "first_response_min", metricLabel: "Tempo de primeira resposta", valueLabel: "4 min" },
      { periodLabel: "09/2026", metricKey: "dso_days", metricLabel: "Dias até o pagamento (DSO)", valueLabel: "30 dia(s)" },
    ]);
  });

  it("chave desconhecida mantém a própria chave como rótulo e unidade pct; sem dados devolve lista vazia", async () => {
    const { rows } = await history([{ metric_key: "xyz", period_start: "2026-10-01", value: 0.5 }]);
    assert.deepEqual(rows, [{ periodLabel: "10/2026", metricKey: "xyz", metricLabel: "xyz", valueLabel: "50.0%" }]);
    const vazio = await history(null);
    assert.deepEqual(vazio.rows, []);
  });
});

describe("getTierProgression", () => {
  const T1 = { id: "t1", full_name: "Ana" };

  type Contract = { profile_id: string; tier: string; module_price: number | null; valid_from: string; valid_to: string | null };
  type Sess = { id: string; therapist_id: string; patient_id: string; status: string; starts_at: string; ends_at: string };

  function sessions(therapistId: string, n: number, status = "realizada"): Sess[] {
    return Array.from({ length: n }, (_, i) => ({
      id: `${therapistId}-s${i}-${status}`,
      therapist_id: therapistId,
      patient_id: "pat",
      status,
      starts_at: "2026-11-02T10:00:00Z",
      ends_at: "2026-11-02T11:00:00Z",
    }));
  }

  async function tiers(s: { therapists?: unknown[]; contracts?: Contract[]; sessions?: Sess[]; notes?: { appointment_id: string; created_at_server: string }[] }) {
    freeze();
    const { getTierProgression } = await mod();
    const fake = createFakeSupabase([
      { table: "profiles", result: { data: s.therapists ?? [T1] } },
      { table: "therapist_contracts", result: { data: s.contracts ?? [] } },
      { table: "appointments", result: { data: s.sessions ?? [] } },
      { table: "session_notes", result: { data: s.notes ?? [] } },
    ]);
    const rows = await getTierProgression(fake.supabase, "clinic-1");
    return { rows, calls: fake.calls };
  }

  const onTimeNotes = (list: Sess[], n: number) =>
    list.slice(0, n).map((x) => ({ appointment_id: x.id, created_at_server: "2026-11-03T10:00:00Z" })); // 23h depois do fim

  it("sem terapeutas ativos devolve lista vazia e não consulta mais nada", async () => {
    const { rows, calls } = await tiers({ therapists: [] });
    assert.deepEqual(rows, []);
    assert.equal(calls.length, 1);
  });

  it("filtra terapeutas ativos, não ocultos, da clínica, ordenados por nome", async () => {
    const { calls } = await tiers({});
    const c = calls[0];
    assert.equal(filterVal(c, "eq", "clinic_id"), "clinic-1");
    assert.equal(filterVal(c, "eq", "role"), "terapeuta");
    assert.equal(filterVal(c, "eq", "hidden_in_app"), false);
    assert.equal(filterVal(c, "eq", "active"), true);
    assert.deepEqual(c.order, [{ col: "full_name", ascending: true }]);
  });

  it("sem contrato: faixa 'Sem contrato', sem preço e sem sessões", async () => {
    const { rows } = await tiers({});
    assert.deepEqual(rows[0], {
      id: "t1",
      name: "Ana",
      tier: "Sem contrato",
      hasContract: false,
      currentModulePrice: null,
      sessions: 0,
      note24hRateLabel: "",
      hasSessions: false,
      nextTierLabel: "Mantém faixa atual",
      eligible: false,
    });
  });

  it("contrato vigente por módulo (valid_from passado, valid_to nulo) define faixa e preço", async () => {
    const { rows } = await tiers({
      contracts: [{ profile_id: "t1", tier: "Pleno", module_price: 480, valid_from: "2026-01-01", valid_to: null }],
    });
    assert.equal(rows[0].tier, "Pleno");
    assert.equal(rows[0].hasContract, true);
    assert.equal(rows[0].currentModulePrice, 480);
  });

  it("contrato legado por hora (module_price nulo) não conta como contrato", async () => {
    const { rows } = await tiers({
      contracts: [{ profile_id: "t1", tier: "Sênior", module_price: null, valid_from: "2026-01-01", valid_to: null }],
    });
    assert.equal(rows[0].hasContract, false);
    assert.equal(rows[0].tier, "Sem contrato");
  });

  it("contrato futuro e contrato já encerrado não contam", async () => {
    const futuro = await tiers({
      contracts: [{ profile_id: "t1", tier: "Pleno", module_price: 400, valid_from: "2026-11-19", valid_to: null }],
    });
    assert.equal(futuro.rows[0].hasContract, false);
    const encerrado = await tiers({
      contracts: [{ profile_id: "t1", tier: "Pleno", module_price: 400, valid_from: "2026-01-01", valid_to: "2026-10-31" }],
    });
    assert.equal(encerrado.rows[0].hasContract, false);
  });

  it("PINADO: contrato com valid_to = hoje (data sem hora) já é tratado como encerrado, porque a data vira 00:00 UTC", async () => {
    const { rows } = await tiers({
      contracts: [{ profile_id: "t1", tier: "Pleno", module_price: 400, valid_from: "2026-01-01", valid_to: "2026-11-18" }],
    });
    assert.equal(rows[0].hasContract, false);
  });

  it("valid_to amanhã ainda vale; valid_from hoje (00:00 UTC) já vale", async () => {
    const { rows } = await tiers({
      contracts: [{ profile_id: "t1", tier: "Pleno", module_price: 400, valid_from: "2026-11-18", valid_to: "2026-11-19" }],
    });
    assert.equal(rows[0].hasContract, true);
  });

  it("PINADO: com dois contratos vigentes do mesmo terapeuta vale o ÚLTIMO da lista devolvida", async () => {
    const { rows } = await tiers({
      contracts: [
        { profile_id: "t1", tier: "Júnior", module_price: 300, valid_from: "2026-01-01", valid_to: null },
        { profile_id: "t1", tier: "Pleno", module_price: 450, valid_from: "2026-02-01", valid_to: null },
      ],
    });
    assert.equal(rows[0].tier, "Pleno");
    assert.equal(rows[0].currentModulePrice, 450);
  });

  it("busca sessões dos últimos 90 dias dos terapeutas listados", async () => {
    const { calls } = await tiers({});
    const c = calls.find((x) => x.table === "appointments")!;
    assert.deepEqual(filterVal(c, "in", "therapist_id"), ["t1"]);
    assert.equal(filterVal(c, "gte", "starts_at"), new Date(Date.parse(NOW) - 90 * 86_400_000).toISOString());
  });

  it("só sessões 'realizada' contam; sem realizadas não consulta session_notes", async () => {
    const list = [...sessions("t1", 3, "falta_familia"), ...sessions("t1", 2, "cancelada_familia")];
    const { rows, calls } = await tiers({ sessions: list });
    assert.equal(rows[0].sessions, 0);
    assert.equal(rows[0].hasSessions, false);
    assert.equal(calls.some((c) => c.table === "session_notes"), false);
  });

  it("evolução em até 24h: nota exatamente 24h após o fim conta; 1 ms depois não conta", async () => {
    const list = sessions("t1", 2);
    const { rows } = await tiers({
      sessions: list,
      notes: [
        { appointment_id: list[0].id, created_at_server: "2026-11-03T11:00:00.000Z" },
        { appointment_id: list[1].id, created_at_server: "2026-11-03T11:00:00.001Z" },
      ],
    });
    assert.equal(rows[0].note24hRateLabel, "50%");
    assert.equal(rows[0].hasSessions, true);
  });

  it("usa a nota mais antiga da sessão; sessão sem nota conta como fora do prazo", async () => {
    const list = sessions("t1", 2);
    const { rows } = await tiers({
      sessions: list,
      notes: [
        { appointment_id: list[0].id, created_at_server: "2026-11-09T10:00:00Z" },
        { appointment_id: list[0].id, created_at_server: "2026-11-02T12:00:00Z" },
      ],
    });
    assert.equal(rows[0].note24hRateLabel, "50%");
  });

  it("elegível: >=98% no prazo E >=10 realizadas", async () => {
    const dez = sessions("t1", 10);
    const ok = await tiers({ sessions: dez, notes: onTimeNotes(dez, 10) });
    assert.equal(ok.rows[0].eligible, true);
    assert.equal(ok.rows[0].nextTierLabel, "Elegível — proposta ao gestor");
    assert.equal(ok.rows[0].note24hRateLabel, "100%");
    assert.equal(ok.rows[0].sessions, 10);
  });

  it("não elegível com 9 sessões mesmo com 100%; nem com 10 sessões e 90%", async () => {
    const nove = sessions("t1", 9);
    const a = await tiers({ sessions: nove, notes: onTimeNotes(nove, 9) });
    assert.equal(a.rows[0].eligible, false);
    assert.equal(a.rows[0].nextTierLabel, "Mantém faixa atual");
    const dez = sessions("t1", 10);
    const b = await tiers({ sessions: dez, notes: onTimeNotes(dez, 9) });
    assert.equal(b.rows[0].eligible, false);
    assert.equal(b.rows[0].note24hRateLabel, "90%");
  });

  it("limite de 98%: 49 de 50 é elegível; 48 de 50 não", async () => {
    const cinquenta = sessions("t1", 50);
    const a = await tiers({ sessions: cinquenta, notes: onTimeNotes(cinquenta, 49) });
    assert.equal(a.rows[0].eligible, true);
    const b = await tiers({ sessions: cinquenta, notes: onTimeNotes(cinquenta, 48) });
    assert.equal(b.rows[0].eligible, false);
  });

  it("PINADO: elegibilidade independe de ter contrato (terapeuta 'Sem contrato' pode sair 'Elegível')", async () => {
    const dez = sessions("t1", 10);
    const { rows } = await tiers({ sessions: dez, notes: onTimeNotes(dez, 10) });
    assert.equal(rows[0].hasContract, false);
    assert.equal(rows[0].eligible, true);
  });

  it("separa sessões por terapeuta", async () => {
    const a = sessions("t1", 2);
    const b = sessions("t2", 1);
    const { rows } = await tiers({
      therapists: [T1, { id: "t2", full_name: "Bia" }],
      sessions: [...a, ...b],
      notes: [{ appointment_id: b[0].id, created_at_server: "2026-11-02T12:00:00Z" }],
    });
    assert.deepEqual(rows.map((r) => [r.id, r.sessions, r.note24hRateLabel]), [["t1", 2, "0%"], ["t2", 1, "100%"]]);
  });
});
