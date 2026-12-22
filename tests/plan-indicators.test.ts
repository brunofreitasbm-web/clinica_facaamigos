// Painel "Plano 2027": períodos, gatilhos e leitura do faturamento das lojas.
// Os números são fictícios; metas reais ficam só no banco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizePosMonth } from "../lib/finance-hub/pos-units.ts";
import { planPeriod, resolvePlanMonth } from "../lib/plan-indicators/period.ts";
import {
  activePrivate,
  buildIndicators,
  parseEntry,
  storeVsGoal,
  targetFor,
  type BuildInput,
  type ContractRow,
  type IndicatorConfig,
  type StoreDay,
  type StoresData,
} from "../lib/plan-indicators/rules.ts";

const config = (key: string, targets: Record<string, number>, extra: Partial<IndicatorConfig> = {}): IndicatorConfig => ({
  key,
  owner: "Dono",
  action: `Agir em ${key}`,
  targets,
  trigger_value: null,
  trigger_from: null,
  ...extra,
});
const NO_NPS = { answers: 0, promoters: 0, detractors: 0 };
const stores = (extra: Partial<StoresData> = {}): StoresData => ({
  days: [],
  goals: {},
  nps: { playground: NO_NPS, playground_grao_para: NO_NPS, circuito: NO_NPS },
  npsPrevious: null,
  ...extra,
});
const contract = (extra: Partial<ContractRow>): ContractRow => ({
  patient_id: "a",
  billing_mode: "pacote",
  monthly_fee: 1000,
  status: "ativo",
  start_date: "2027-01-10",
  end_date: "2027-07-10",
  updated_at: "2027-01-10",
  ...extra,
});
const closed = planPeriod("2027-03", "2027-04-05");
function build(input: Partial<BuildInput>) {
  const { automatic, typed } = buildIndicators({
    period: closed,
    configs: [],
    entries: {},
    stores: stores(),
    clinic: { contracts: [], patients: [] },
    ...input,
  });
  return Object.fromEntries([...automatic, ...typed].map((r) => [r.key, r]));
}
const allDays = (from: number, to: number, month: string, store: StoreDay["store"], cents: number, orders = 1): StoreDay[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ date: `${month}-${String(from + i).padStart(2, "0")}`, store, cents, orders }));

test("receita da loja é o total dos pedidos; forma desconhecida entra no caixa sem quebrar", () => {
  const r = summarizePosMonth({
    por_dia: [
      { data: "2026-11-01", unit_id: "u", pedidos: 2, total_cents: 15000 },
      { data: "2026-11-02", unit_id: "u", pedidos: 1, total_cents: 5050 },
    ],
    por_forma_pagamento: [
      { forma: "PIX", total_cents: 20000 },
      { forma: "OUTRO", total_cents: 50 },
    ],
  });
  assert.equal(r.receitaBruta, 200.5);
  assert.equal(r.entradaCaixa, 200.5);
  assert.equal(r.porMetodo.PIX, 200);
  assert.equal(r.porMetodo.DINHEIRO, 0);
});

test("mês da tela: primeira semana abre no mês fechado; escolha inválida ou futura é ignorada", () => {
  assert.equal(resolvePlanMonth(undefined, "2027-02-03"), "2027-01");
  assert.equal(resolvePlanMonth(undefined, "2027-02-08"), "2027-02");
  assert.equal(resolvePlanMonth("2026-10", "2027-02-08"), "2026-10");
  for (const bad of ["2026-07", "2027-03", "2027-13", "x"]) assert.equal(resolvePlanMonth(bad, "2027-02-20"), "2027-02");
});

test("período aberto vai até ontem e compara com os mesmos dias; fechado compara mês inteiro", () => {
  const open = planPeriod("2026-12", "2026-12-22");
  assert.deepEqual(open.window, { start: "2026-12-01", end: "2026-12-21" });
  assert.deepEqual(open.previousWindow, { start: "2026-11-01", end: "2026-11-21" });
  assert.deepEqual(planPeriod("2026-11", "2026-12-22").previousWindow, { start: "2026-10-01", end: "2026-10-31" });
  assert.deepEqual(planPeriod("2027-03", "2027-03-31").previousWindow, { start: "2027-02-01", end: "2027-02-28" });
  assert.equal(planPeriod("2027-03", "2027-03-01").window, null);
  assert.equal(planPeriod("2026-09", "2026-12-22").previousWindow, null);
});

test("a meta vale do mês da chave em diante", () => {
  const c = config("x", { "2027-03": 10, "2027-06": 20 });
  assert.deepEqual(targetFor(c, "2027-01"), { current: null, next: { month: "2027-03", value: 10 } });
  assert.equal(targetFor(c, "2027-05").current, 10);
  assert.equal(targetFor(c, "2028-01").current, 20);
});

test("meta diária usa o dia da semana ISO e conta dia sem venda como abaixo", () => {
  // 2027-03-07 é domingo (7): a meta alta só vale nele.
  const goals = { circuito: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100, 7: 500 } };
  const period = planPeriod("2027-03", "2027-03-08");
  const days = allDays(1, 4, "2027-03", "circuito", 100);
  const r = storeVsGoal(stores({ goals, days }), "circuito", period)!;
  assert.equal(r.goal, 11);
  assert.equal(r.revenue, 4);
  assert.equal(r.daysBelow, 3); // 5, 6 e 7 sem venda
  assert.equal(storeVsGoal(stores({ goals, days }), "playground", period), null);
});

test("três dias seguidos abaixo disparam a ação; dois não", () => {
  const goals = { circuito: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, 100])) };
  const configs = [config("lojas_faturamento", {}, { trigger_value: 3 })];
  const at = (lastSale: number) =>
    build({
      configs,
      period: planPeriod("2027-03", "2027-03-11"),
      stores: stores({ goals, days: allDays(1, lastSale, "2027-03", "circuito", 100) }),
    }).lojas_faturamento;
  assert.equal(at(8).status, "atencao");
  assert.equal(at(8).action, null);
  assert.equal(at(7).status, "agir");
  assert.equal(at(7).action, "Agir em lojas_faturamento");
});

test("Grão-Pará só é cobrado com o mês fechado e a partir do mês do gatilho", () => {
  const configs = [config("grao_para", { "2027-03": 100, "2027-06": 200 }, { trigger_from: "2027-06-01" })];
  const run = (month: string, today: string) =>
    build({ configs, period: planPeriod(month, today), stores: stores({ days: allDays(1, 1, month, "playground_grao_para", 5000) }) }).grao_para;
  assert.equal(run("2027-02", "2027-03-05").status, "acompanhar");
  assert.equal(run("2027-03", "2027-04-05").status, "atencao");
  assert.equal(run("2027-06", "2027-06-20").status, "acompanhar");
  assert.equal(run("2027-06", "2027-07-05").status, "agir");
});

test("Circuito: média só dos meses fechados", () => {
  const days = [10000, 20000, 30000, 90000].flatMap((c, i) => allDays(1, 1, `2027-0${i + 1}`, "circuito", c));
  const open = build({ period: planPeriod("2027-04", "2027-04-10"), stores: stores({ days }) }).circuito_media;
  assert.match(open.value!, /200/);
  assert.deepEqual(open.details, ["Meses na conta: jan/2027, fev/2027, mar/2027"]);
});

test("queda de ticket em uma loja dispara mesmo com a média geral em alta", () => {
  const days = [
    ...allDays(1, 1, "2027-02", "circuito", 10000, 1),
    ...allDays(1, 1, "2027-02", "playground", 10000, 1),
    ...allDays(1, 1, "2027-03", "circuito", 9000, 1),
    ...allDays(1, 1, "2027-03", "playground", 20000, 1),
  ];
  const r = build({ configs: [config("ticket_lojas", {}, { trigger_value: 5 })], stores: stores({ days }) }).ticket_lojas;
  assert.equal(r.status, "agir");
  assert.match(r.reason!, /Circuito: queda de 10%/);
});

test("NPS: qualquer família insatisfeita dispara, mesmo acima da meta", () => {
  const nps = { playground: { answers: 30, promoters: 29, detractors: 1 }, playground_grao_para: NO_NPS, circuito: NO_NPS };
  const r = build({ configs: [config("nps_lojas", { "2026-09": 90 })], stores: stores({ nps }) }).nps_lojas;
  assert.equal(r.value, "93");
  assert.equal(r.status, "agir");
  assert.match(r.reason!, /1 família insatisfeita.*Parque Shopping/);
  assert.equal(build({}).nps_lojas.status, "indisponivel");
});

test("particular ativo: só pacote, por família, e contrato vencido segue ativo até ser encerrado", () => {
  const rows = [
    contract({}),
    contract({ start_date: "2027-02-01" }),
    contract({ patient_id: "b", billing_mode: "avulsa" }),
    contract({ patient_id: "c", status: "cancelado", updated_at: "2027-03-15" }),
  ];
  assert.deepEqual([...activePrivate(rows, "2027-03-01")], [["a", 2000], ["c", 1000]]);
  assert.deepEqual([...activePrivate(rows, "2027-12-01").keys()], ["a"]);
});

test("saída de particulares usa quem começou o mês; renovação não conta como saída", () => {
  const contracts = [
    contract({ patient_id: "a", status: "encerrado", updated_at: "2027-03-10" }),
    contract({ patient_id: "a", start_date: "2027-03-10" }),
    contract({ patient_id: "b", status: "cancelado", updated_at: "2027-03-15" }),
    contract({ patient_id: "c", start_date: "2027-03-20" }),
  ];
  const r = build({ configs: [config("particular_saida", { "2027-01": 5 })], clinic: { contracts, patients: [] } });
  assert.equal(r.particular_saida.value, "50%");
  assert.equal(r.particular_saida.status, "agir");
  assert.equal(r.particulares_ativos.value, "2");
});

test("convênio dominante só dispara no segundo mês acima da meta", () => {
  const patients = [
    { created_at: "2027-01-01", payer: "A" },
    { created_at: "2027-01-01", payer: "B" },
    { created_at: "2027-03-05", payer: "A" },
  ];
  const run = (period: BuildInput["period"]) =>
    build({ period, configs: [config("convenio_maior", { "2027-01": 60 })], clinic: { contracts: [], patients } }).convenio_maior;
  assert.equal(run(closed).status, "atencao");
  assert.equal(run(planPeriod("2027-04", "2027-05-05")).status, "agir");
});

test("digitados: calculam sobre o faturado e pedem o que falta", () => {
  const configs = [config("glosa", { "2027-01": 3 }), config("iasep_atraso", { "2027-01": 2 }), config("custo_particular", { "2027-01": 100 }, { trigger_value: 150 })];
  const clinic = { contracts: [contract({ start_date: "2027-03-02" })], patients: [] };
  const r = build({
    configs,
    clinic,
    entries: { faturado_clinica: { "2027-03": 1000 }, glosa: { "2027-03": 40 }, iasep_atraso: { "2027-03": 1500 }, gasto_anuncios: { "2027-03": 120 } },
  });
  assert.equal(r.glosa.value, "4% do faturado");
  assert.equal(r.glosa.status, "agir");
  assert.equal(r.iasep_atraso.status, "ok");
  assert.equal(r.custo_particular.status, "atencao");
  assert.equal(r.folha_variavel.status, "informar");
  const alone = build({ configs, entries: { glosa: { "2027-03": 40 } } }).glosa;
  assert.match(alone.reason!, /Informe também o faturado/);
  assert.equal(build({ period: planPeriod("2027-03", "2027-03-20") }).glosa.status, "acompanhar");
});

test("faturado 10% abaixo só dispara no segundo mês seguido", () => {
  const configs = [config("faturado_clinica", { "2027-02": 1000 }, { trigger_value: 10 })];
  const run = (feb: number) => build({ configs, entries: { faturado_clinica: { "2027-02": feb, "2027-03": 800 } } }).faturado_clinica.status;
  assert.equal(run(950), "atencao");
  assert.equal(run(850), "agir");
});

test("fonte fora do ar avisa e não derruba o resto", () => {
  const r = build({ stores: null, clinic: null });
  assert.equal(r.grao_para.status, "indisponivel");
  assert.equal(r.particulares_ativos.status, "indisponivel");
  assert.equal(Object.keys(r).length, 14);
});

test("campo aceita número brasileiro e recusa texto", () => {
  assert.equal(parseEntry("R$ 80.000,50", "R$"), 80000.5);
  assert.equal(parseEntry("80000", "R$"), 80000);
  assert.equal(parseEntry("2.5", "%"), 2.5);
  assert.equal(parseEntry("1.000", "R$"), 1000);
  assert.equal(parseEntry("  ", "R$"), null);
  for (const bad of ["80 mil", "-5", "1,2,3"]) assert.equal(parseEntry(bad, "R$"), undefined);
  assert.equal(parseEntry("120", "%"), undefined);
});
