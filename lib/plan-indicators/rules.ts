// Regras dos 14 indicadores do plano: valor, comparação, meta e gatilho. Puro (sem banco e
// sem React). Metas, donos e ações vêm de `plan_indicators`; nada disso fica no código
// porque o repositório é público.
import { addCalendarDays } from "@/lib/period";
import { computeVariation, type KpiComparison, type VariationOptions } from "@/lib/kpi-variation";
import { SERIES_START, shiftMonth, type DayWindow, type PlanPeriod } from "./period";

export const ENTRY_KEYS = ["faturado_clinica", "iasep_atraso", "glosa", "gasto_anuncios", "folha_variavel"] as const;
export type EntryKey = (typeof ENTRY_KEYS)[number];

export type IndicatorKey =
  | "lojas_faturamento"
  | "grao_para"
  | "circuito_media"
  | "ticket_lojas"
  | "nps_lojas"
  | "convenio_maior"
  | "particulares_ativos"
  | "particular_valor"
  | "particular_saida"
  | "faturado_clinica"
  | "iasep_atraso"
  | "glosa"
  | "custo_particular"
  | "folha_variavel";

export type IndicatorConfig = {
  key: string;
  owner: string;
  action: string;
  targets: Record<string, number>;
  trigger_value: number | null;
  trigger_from: string | null;
};

export type StoreSlug = "playground" | "playground_grao_para" | "circuito";
export const STORE_LABEL: Record<StoreSlug, string> = {
  playground: "Parque Shopping",
  playground_grao_para: "Grão-Pará",
  circuito: "Circuito",
};
const STORES = Object.keys(STORE_LABEL) as StoreSlug[];

export type StoreDay = { date: string; store: StoreSlug; orders: number; cents: number };
/** Meta do dia por loja: dia da semana ISO (1 = segunda, 7 = domingo) → centavos. */
export type StoreGoals = Partial<Record<StoreSlug, Partial<Record<number, number>>>>;
export type NpsCount = { answers: number; promoters: number; detractors: number };
export type StoresData = {
  days: StoreDay[];
  goals: StoreGoals;
  nps: Record<StoreSlug, NpsCount>;
  npsPrevious: NpsCount | null;
};

export type ContractRow = {
  patient_id: string;
  billing_mode: string;
  monthly_fee: number;
  status: string;
  start_date: string;
  end_date: string | null;
  updated_at: string;
};
export type PatientRow = { created_at: string; payer: string | null };
export type ClinicData = { contracts: ContractRow[]; patients: PatientRow[] };

export type Entries = Partial<Record<EntryKey, Partial<Record<string, number>>>>;

/** agir = gatilho disparou; atencao = abaixo da meta; acompanhar = meta ainda não vale; informar = falta número. */
export type IndicatorStatus = "agir" | "atencao" | "informar" | "indisponivel" | "acompanhar" | "ok";
export const STATUS_LABEL: Record<IndicatorStatus, string> = {
  agir: "Precisa de ação",
  atencao: "Abaixo da meta",
  informar: "Falta informar",
  indisponivel: "Sem dado",
  acompanhar: "Em acompanhamento",
  ok: "No caminho",
};
const STATUS_ORDER: IndicatorStatus[] = ["agir", "atencao", "informar", "indisponivel", "acompanhar", "ok"];

export type IndicatorRow = {
  key: IndicatorKey;
  name: string;
  owner: string | null;
  value: string | null;
  comparison: KpiComparison;
  target: string;
  status: IndicatorStatus;
  /** O que explica a situação, em uma frase. */
  reason: string | null;
  /** Só vem preenchida quando o gatilho disparou. */
  action: string | null;
  details: string[];
  entry?: { key: EntryKey; label: string; unit: "R$" | "%"; value: number | null };
};

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const brl = (n: number) => money.format(n);
const pct = (n: number) => `${decimal.format(n)}%`;
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const shortMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]}/${month.slice(0, 4)}`;
const dayLabel = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Meta que vale no mês (última chave até ele) e a próxima, se ainda não houver nenhuma. */
export function targetFor(config: IndicatorConfig | undefined, month: string) {
  const keys = Object.keys(config?.targets ?? {}).sort();
  const currentKey = keys.filter((k) => k <= month).at(-1);
  const nextKey = keys.find((k) => k > month);
  return {
    current: currentKey ? Number(config!.targets[currentKey]) : null,
    next: nextKey ? { month: nextKey, value: Number(config!.targets[nextKey]) } : null,
  };
}

function targetText(config: IndicatorConfig | undefined, month: string, format: (n: number) => string): string {
  const { current, next } = targetFor(config, month);
  if (current !== null) return format(current);
  return next ? `${format(next.value)} em ${shortMonth(next.month)}` : "Meta a definir";
}

const triggerOn = (config: IndicatorConfig | undefined, month: string) =>
  !!config && (!config.trigger_from || month >= config.trigger_from.slice(0, 7));

const isoWeekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

function eachDay({ start, end }: DayWindow): string[] {
  const days: string[] = [];
  for (let d = start; d <= end; d = addCalendarDays(d, 1)) days.push(d);
  return days;
}

function storeTotals(days: StoreDay[], window: DayWindow | null, store?: StoreSlug) {
  const rows = window
    ? days.filter((d) => d.date >= window.start && d.date <= window.end && (!store || d.store === store))
    : [];
  return { reais: sum(rows.map((r) => r.cents)) / 100, orders: sum(rows.map((r) => r.orders)) };
}

/** Faturamento contra a meta diária de uma loja; null se a loja não tem meta cadastrada. */
export function storeVsGoal(data: StoresData, store: StoreSlug, period: PlanPeriod) {
  const goals = data.goals[store];
  if (!period.window || !goals || !Object.values(goals).some((g) => (g ?? 0) > 0)) return null;
  const byDate = new Map(data.days.filter((d) => d.store === store).map((d) => [d.date, d.cents]));
  let goalCents = 0;
  let run = 0;
  let longest = 0;
  for (const date of eachDay(period.window)) {
    const goal = goals[isoWeekday(date)] ?? 0;
    if (goal <= 0) continue;
    goalCents += goal;
    run = (byDate.get(date) ?? 0) < goal ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return {
    revenue: storeTotals(data.days, period.window, store).reais,
    goal: goalCents / 100,
    // Mês em andamento: a sequência que ainda está aberta. Mês fechado: a maior do mês.
    daysBelow: period.open ? run : longest,
  };
}

/** Primeiro dia em que o contrato já não vale. Contrato ativo fica aberto mesmo com a renovação atrasada. */
function contractEnd(c: ContractRow): string | null {
  if (c.status === "ativo") return null;
  const changed = c.updated_at.slice(0, 10);
  return c.end_date && c.end_date < changed ? c.end_date : changed;
}

/** Particular ativo = família com pacote mensal vigente no dia. Cobrança avulsa não conta. */
export function activePrivate(contracts: ContractRow[], date: string): Map<string, number> {
  const fees = new Map<string, number>();
  for (const c of contracts) {
    if (c.billing_mode !== "pacote" || c.start_date > date) continue;
    const end = contractEnd(c);
    if (end && end <= date) continue;
    fees.set(c.patient_id, (fees.get(c.patient_id) ?? 0) + Number(c.monthly_fee));
  }
  return fees;
}

function privateMonth(contracts: ContractRow[], start: string, end: string) {
  const before = activePrivate(contracts, addCalendarDays(start, -1));
  const now = activePrivate(contracts, end);
  const left = [...before.keys()].filter((id) => !now.has(id)).length;
  const firstStart = new Map<string, string>();
  for (const c of contracts) {
    if (c.billing_mode !== "pacote") continue;
    const seen = firstStart.get(c.patient_id);
    if (!seen || c.start_date < seen) firstStart.set(c.patient_id, c.start_date);
  }
  return {
    active: now.size,
    average: now.size ? sum([...now.values()]) / now.size : null,
    base: before.size,
    left,
    leftPct: before.size ? (left / before.size) * 100 : null,
    joined: [...firstStart.values()].filter((d) => d >= start && d <= end).length,
  };
}

function payerShares(patients: PatientRow[], end: string) {
  const inBase = patients.filter((p) => p.created_at <= end);
  const counts = new Map<string, number>();
  for (const p of inBase) counts.set(p.payer ?? "Sem convênio informado", (counts.get(p.payer ?? "Sem convênio informado") ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count, share: (count / inBase.length) * 100 }))
    .sort((a, b) => b.count - a.count);
}
const topInsurer = (shares: ReturnType<typeof payerShares>) =>
  shares.find((s) => s.name !== "Sem convênio informado" && s.name !== "Particular") ?? null;

const npsScore = (n: NpsCount | null) => (n && n.answers ? ((n.promoters - n.detractors) / n.answers) * 100 : null);

export type BuildInput = {
  period: PlanPeriod;
  configs: IndicatorConfig[];
  entries: Entries;
  /** null = a fonte não respondeu; a tela avisa e segue com o resto. */
  stores: StoresData | null;
  clinic: ClinicData | null;
};

export function buildIndicators(input: BuildInput): { automatic: IndicatorRow[]; typed: IndicatorRow[] } {
  const { period, entries, stores, clinic } = input;
  const { month, previousMonth } = period;
  const configs = new Map(input.configs.map((c) => [c.key, c]));
  const reference = period.open ? "mesmos dias do mês anterior" : "mês anterior";

  type Draft = {
    key: IndicatorKey;
    name: string;
    value: string | null;
    current?: number | null;
    previous?: number | null;
    variation?: VariationOptions;
    target: string;
    below?: boolean;
    triggered?: boolean;
    waiting?: boolean;
    status?: IndicatorStatus;
    reason?: string | null;
    details?: string[];
    entry?: IndicatorRow["entry"];
  };
  const row = (d: Draft): IndicatorRow => {
    const config = configs.get(d.key);
    const status: IndicatorStatus =
      d.status ??
      (d.value === null
        ? "indisponivel"
        : d.triggered && triggerOn(config, month)
          ? "agir"
          : d.waiting
            ? "acompanhar"
            : d.below
              ? "atencao"
              : "ok");
    return {
      key: d.key,
      name: d.name,
      owner: config?.owner ?? null,
      value: d.value,
      comparison: computeVariation(d.current, d.previous, { reference, ...d.variation }),
      target: d.target,
      status,
      reason: d.reason ?? null,
      action: status === "agir" ? (config?.action ?? null) : null,
      details: d.details ?? [],
      entry: d.entry,
    };
  };

  const automatic = [...storeRows(), ...clinicRows()];
  return { automatic: byUrgency(automatic), typed: typedRows() };

  function storeRows(): IndicatorRow[] {
    const names: [IndicatorKey, string][] = [
      ["lojas_faturamento", "Faturamento das lojas"],
      ["grao_para", "Grão-Pará"],
      ["circuito_media", "Circuito, média de 3 meses"],
      ["ticket_lojas", "Ticket médio das lojas"],
      ["nps_lojas", "Satisfação nas lojas (NPS)"],
    ];
    if (!stores || !period.window) {
      const reason = stores
        ? "O primeiro dia do mês ainda não fechou. Volte amanhã ou escolha o mês anterior."
        : "O caixa das lojas não respondeu. Recarregue a página em alguns minutos.";
      return names.map(([key, name]) =>
        row({ key, name, value: null, target: targetText(configs.get(key), month, key === "nps_lojas" ? String : brl), reason }),
      );
    }

    // 1. Faturamento contra a meta diária
    const vs = STORES.map((store) => ({ store, vs: storeVsGoal(stores, store, period) }));
    const withGoal = vs.filter((v) => v.vs !== null) as { store: StoreSlug; vs: NonNullable<(typeof vs)[number]["vs"]> }[];
    const revenue = sum(withGoal.map((v) => v.vs.revenue));
    const goal = sum(withGoal.map((v) => v.vs.goal));
    const streaks = withGoal.filter((v) => v.vs.daysBelow >= (configs.get("lojas_faturamento")?.trigger_value ?? 3));
    const lojas = row({
      key: "lojas_faturamento",
      name: names[0][1],
      value: goal > 0 ? brl(revenue) : null,
      current: revenue,
      previous: period.previousWindow
        ? sum(withGoal.map((v) => storeTotals(stores.days, period.previousWindow, v.store).reais))
        : null,
      target:
        goal > 0
          ? `${brl(goal)}${period.open ? ` até ${dayLabel(period.window.end)}` : ""} (${pct((revenue / goal) * 100)} atingido)`
          : "Meta a definir",
      below: revenue < goal,
      triggered: streaks.length > 0,
      reason:
        goal > 0
          ? streaks.map((s) => `${STORE_LABEL[s.store]}: ${s.vs.daysBelow} dias seguidos abaixo`).join(" · ") || null
          : "Nenhuma loja tem meta diária cadastrada no PDV.",
      details: vs.map(({ store, vs: v }) => {
        const total = brl(storeTotals(stores.days, period.window, store).reais);
        return v
          ? `${STORE_LABEL[store]}: ${total} de ${brl(v.goal)} (${pct((v.revenue / v.goal) * 100)})`
          : `${STORE_LABEL[store]}: ${total}, fora da conta por não ter meta diária no PDV`;
      }),
    });

    // 2. Grão-Pará contra o ponto de equilíbrio
    const gpConfig = configs.get("grao_para");
    const gp = storeTotals(stores.days, period.window, "playground_grao_para").reais;
    const gpTarget = targetFor(gpConfig, month).current;
    const graoPara = row({
      key: "grao_para",
      name: names[1][1],
      value: brl(gp),
      current: gp,
      previous: period.previousWindow
        ? storeTotals(stores.days, period.previousWindow, "playground_grao_para").reais
        : null,
      target: targetText(gpConfig, month, brl),
      // Mês em andamento não se compara com a meta do mês inteiro.
      waiting: gpTarget === null || period.open,
      below: gpTarget !== null && gp < gpTarget,
      triggered: !period.open && gpTarget !== null && gp < gpTarget,
      reason: period.open && gpTarget !== null ? "A meta é do mês inteiro e só é avaliada no fechamento." : null,
    });

    // 3. Circuito, média dos últimos 3 meses fechados
    const cConfig = configs.get("circuito_media");
    const lastClosed = period.open ? previousMonth : month;
    const average = (last: string) => {
      const months = [0, -1, -2].map((n) => shiftMonth(last, n)).filter((m) => m >= SERIES_START);
      if (!months.length) return null;
      const total = sum(stores.days.filter((d) => d.store === "circuito" && months.includes(d.date.slice(0, 7))).map((d) => d.cents));
      return { value: total / 100 / months.length, months };
    };
    const avg = average(lastClosed);
    const avgBefore = average(shiftMonth(lastClosed, -1));
    const cTarget = targetFor(cConfig, month).current;
    const circuito = row({
      key: "circuito_media",
      name: names[2][1],
      value: avg ? brl(avg.value) : null,
      current: avg?.value,
      previous: avgBefore?.value,
      variation: { reference: "média do mês anterior" },
      target: targetText(cConfig, month, brl),
      waiting: cTarget === null,
      below: cTarget !== null && !!avg && avg.value < cTarget,
      triggered: cTarget !== null && !!avg && avg.value < cTarget,
      reason: avg ? null : "Ainda não há mês fechado para calcular a média.",
      details: avg ? [`Meses na conta: ${[...avg.months].reverse().map(shortMonth).join(", ")}`] : [],
    });

    // 4. Ticket médio
    const tConfig = configs.get("ticket_lojas");
    const drop = tConfig?.trigger_value ?? 5;
    const ticket = (window: DayWindow | null, store?: StoreSlug) => {
      const t = storeTotals(stores.days, window, store);
      return t.orders ? t.reais / t.orders : null;
    };
    const tickets = STORES.map((store) => {
      const now = ticket(period.window, store);
      const before = ticket(period.previousWindow, store);
      return { store, now, before, change: now !== null && before ? ((now - before) / before) * 100 : null };
    });
    const fell = tickets.filter((t) => t.change !== null && t.change <= -drop);
    const ticketNow = ticket(period.window);
    const ticketBefore = ticket(period.previousWindow);
    const ticketRow = row({
      key: "ticket_lojas",
      name: names[3][1],
      value: ticketNow === null ? null : brl(ticketNow),
      current: ticketNow,
      previous: ticketBefore,
      target: ticketBefore === null ? "Igual ou maior que o mês anterior" : `${brl(ticketBefore)} ou mais`,
      waiting: ticketBefore === null,
      below: ticketNow !== null && ticketBefore !== null && ticketNow < ticketBefore,
      triggered: fell.length > 0,
      reason: fell.map((t) => `${STORE_LABEL[t.store]}: queda de ${pct(Math.abs(t.change!))}`).join(" · ") || null,
      details: tickets.map(
        (t) => `${STORE_LABEL[t.store]}: ${t.now === null ? "sem vendas" : brl(t.now)}${t.before === null ? "" : ` (antes ${brl(t.before)})`}`,
      ),
    });

    // 5. NPS
    const nConfig = configs.get("nps_lojas");
    const total = STORES.reduce<NpsCount>(
      (acc, s) => ({
        answers: acc.answers + stores.nps[s].answers,
        promoters: acc.promoters + stores.nps[s].promoters,
        detractors: acc.detractors + stores.nps[s].detractors,
      }),
      { answers: 0, promoters: 0, detractors: 0 },
    );
    const nps = npsScore(total);
    const npsTarget = targetFor(nConfig, month).current;
    const npsBelow = nps !== null && npsTarget !== null && nps < npsTarget;
    const npsRow = row({
      key: "nps_lojas",
      name: names[4][1],
      value: nps === null ? null : String(Math.round(nps)),
      current: nps,
      previous: npsScore(stores.npsPrevious),
      variation: { mode: "abs", unit: " pontos" },
      target: npsTarget === null ? targetText(nConfig, month, String) : `${npsTarget} ou mais`,
      waiting: npsTarget === null,
      below: npsBelow,
      triggered: npsBelow || total.detractors > 0,
      reason:
        nps === null
          ? "Nenhuma resposta no período."
          : total.detractors > 0
            ? `${total.detractors} ${total.detractors === 1 ? "família insatisfeita (nota 0 a 6)" : "famílias insatisfeitas (nota 0 a 6)"}: ${STORES.filter((s) => stores.nps[s].detractors > 0).map((s) => STORE_LABEL[s]).join(", ")}`
            : null,
      details: STORES.map((s) => {
        const n = stores.nps[s];
        const score = npsScore(n);
        return `${STORE_LABEL[s]}: ${score === null ? "sem respostas" : `${Math.round(score)} (${n.answers} ${n.answers === 1 ? "resposta" : "respostas"})`}`;
      }),
    });

    return [lojas, graoPara, circuito, ticketRow, npsRow];
  }

  function clinicRows(): IndicatorRow[] {
    const start = `${month}-01`;
    const end = period.window?.end ?? start;
    const names: [IndicatorKey, string][] = [
      ["convenio_maior", "Maior convênio da carteira"],
      ["particulares_ativos", "Particulares com pacote mensal"],
      ["particular_valor", "Valor médio do particular"],
      ["particular_saida", "Saída de particulares"],
    ];
    if (!clinic) {
      return names.map(([key, name]) =>
        row({
          key,
          name,
          value: null,
          target: targetText(configs.get(key), month, key === "particular_valor" ? brl : key === "particulares_ativos" ? String : pct),
          reason: "Não foi possível ler os pacientes agora. Recarregue a página.",
        }),
      );
    }
    const previousEnd = period.previousWindow?.end ?? addCalendarDays(start, -1);

    // 6. Maior convênio
    const shares = payerShares(clinic.patients, end);
    const top = topInsurer(shares);
    const topBefore = topInsurer(payerShares(clinic.patients, addCalendarDays(start, -1)));
    const convConfig = configs.get("convenio_maior");
    const convTarget = targetFor(convConfig, month).current;
    const convBelow = convTarget !== null && !!top && top.share > convTarget;
    const convenio = row({
      key: "convenio_maior",
      name: names[0][1],
      value: top ? `${pct(top.share)} ${top.name}` : null,
      current: top?.share,
      previous: topBefore?.share,
      variation: { mode: "abs", unit: " p.p.", higherIsBetter: false, reference: "fim do mês anterior" },
      target: `Até ${targetText(convConfig, month, pct)}`,
      waiting: convTarget === null,
      below: convBelow,
      triggered: convBelow && !!topBefore && topBefore.share > convTarget!,
      reason: top ? null : "Nenhum paciente com convênio cadastrado.",
      details: shares.map((s) => `${s.name}: ${s.count} ${s.count === 1 ? "paciente" : "pacientes"} (${pct(s.share)})`),
    });

    const now = privateMonth(clinic.contracts, start, end);
    const before = privateMonth(clinic.contracts, `${previousMonth}-01`, previousEnd);

    // 7. Particulares ativos
    const aConfig = configs.get("particulares_ativos");
    const aTarget = targetFor(aConfig, month).current;
    const gap = aTarget === null ? 0 : aTarget - now.active;
    const single = new Set(
      clinic.contracts.filter((c) => c.billing_mode === "avulsa" && c.status === "ativo" && c.start_date <= end).map((c) => c.patient_id),
    ).size;
    const ativos = row({
      key: "particulares_ativos",
      name: names[1][1],
      value: String(now.active),
      current: now.active,
      previous: before.active,
      variation: { mode: "abs" },
      target: targetText(aConfig, month, String),
      waiting: aTarget === null,
      below: gap > 0,
      triggered: aTarget !== null && gap >= (aConfig?.trigger_value ?? 2),
      reason: gap > 0 ? `Faltam ${gap} para a meta do mês` : null,
      details: single ? [`${single} com cobrança avulsa, fora desta conta`] : [],
    });

    // 8. Valor médio
    const vConfig = configs.get("particular_valor");
    const vTarget = targetFor(vConfig, month).current;
    const valor = row({
      key: "particular_valor",
      name: names[2][1],
      value: now.average === null ? null : `${brl(now.average)} por mês`,
      current: now.average,
      previous: before.average,
      target: vTarget === null ? targetText(vConfig, month, brl) : `${brl(vTarget)} ou mais`,
      waiting: vTarget === null,
      below: vTarget !== null && now.average !== null && now.average < vTarget,
      triggered: now.average !== null && !!vConfig?.trigger_value && now.average < vConfig.trigger_value,
      reason: now.average === null ? "Nenhum particular com pacote mensal no período." : null,
    });

    // 9. Saída
    const sConfig = configs.get("particular_saida");
    const sTarget = targetFor(sConfig, month).current;
    const over = now.leftPct !== null && sTarget !== null && now.leftPct > sTarget;
    const saida = row({
      key: "particular_saida",
      name: names[3][1],
      value: now.leftPct === null ? null : pct(now.leftPct),
      current: now.leftPct,
      previous: before.leftPct,
      variation: { mode: "abs", unit: " p.p.", higherIsBetter: false },
      target: `Até ${targetText(sConfig, month, pct)}`,
      status: now.leftPct === null ? "acompanhar" : undefined,
      waiting: sTarget === null,
      below: over,
      triggered: over,
      reason:
        now.leftPct === null
          ? "O mês começou sem particulares com pacote mensal."
          : now.left > 0
            ? `${now.left} de ${now.base} ${now.left === 1 ? "saiu" : "saíram"}`
            : null,
    });
    return [convenio, ativos, valor, saida];
  }

  function typedRows(): IndicatorRow[] {
    const get = (key: EntryKey, m: string) => entries[key]?.[m] ?? null;
    const now = Object.fromEntries(ENTRY_KEYS.map((k) => [k, get(k, month)])) as Record<EntryKey, number | null>;
    const before = Object.fromEntries(ENTRY_KEYS.map((k) => [k, get(k, previousMonth)])) as Record<EntryKey, number | null>;
    const monthRef = { reference: "mês anterior" };
    const ratio = (a: number | null, b: number | null) => (a !== null && b ? a / b : null);
    // Com o mês em andamento o número ainda nem existe: só vira pendência depois do fechamento.
    const missing = (value: number | null): IndicatorStatus | undefined =>
      value === null ? (period.open ? "acompanhar" : "informar") : undefined;
    const needsBilling = "Informe também o faturado da Clínica para calcular.";

    const fConfig = configs.get("faturado_clinica");
    const fTarget = targetFor(fConfig, month).current;
    const fTargetBefore = targetFor(fConfig, previousMonth).current;
    const margin = 1 - (fConfig?.trigger_value ?? 10) / 100;
    const short = (v: number | null, t: number | null) => v !== null && t !== null && v < t * margin;
    const faturado = row({
      key: "faturado_clinica",
      name: "Faturado da Clínica",
      value: now.faturado_clinica === null ? null : brl(now.faturado_clinica),
      current: now.faturado_clinica,
      previous: before.faturado_clinica,
      variation: monthRef,
      target: targetText(fConfig, month, brl),
      status: missing(now.faturado_clinica),
      waiting: fTarget === null,
      below: fTarget !== null && now.faturado_clinica !== null && now.faturado_clinica < fTarget,
      triggered: short(now.faturado_clinica, fTarget) && short(before.faturado_clinica, fTargetBefore),
      entry: { key: "faturado_clinica", label: "Total faturado no mês", unit: "R$", value: now.faturado_clinica },
    });

    const iConfig = configs.get("iasep_atraso");
    const iTarget = targetFor(iConfig, month).current;
    const late = ratio(now.iasep_atraso, now.faturado_clinica);
    const iOver = late !== null && iTarget !== null && late > iTarget;
    const monthsText = (n: number) => `${decimal.format(n)} ${n === 1 ? "mês" : "meses"}`;
    const iasep = row({
      key: "iasep_atraso",
      name: "IASEP em atraso",
      value: now.iasep_atraso === null ? null : late === null ? brl(now.iasep_atraso) : `${monthsText(late)} de faturado`,
      current: now.iasep_atraso,
      previous: before.iasep_atraso,
      variation: { ...monthRef, higherIsBetter: false },
      target: iTarget === null ? targetText(iConfig, month, monthsText) : `Até ${monthsText(iTarget)} de faturado`,
      status: missing(now.iasep_atraso),
      waiting: late === null || iTarget === null,
      below: iOver,
      triggered: iOver,
      reason: now.iasep_atraso !== null && late === null ? needsBilling : null,
      entry: { key: "iasep_atraso", label: "Valor a receber em atraso", unit: "R$", value: now.iasep_atraso },
    });

    const gConfig = configs.get("glosa");
    const gTarget = targetFor(gConfig, month).current;
    const share = ratio(now.glosa, now.faturado_clinica);
    const shareBefore = ratio(before.glosa, before.faturado_clinica);
    const gOver = share !== null && gTarget !== null && share * 100 > gTarget;
    const glosa = row({
      key: "glosa",
      name: "Glosa",
      value: now.glosa === null ? null : share === null ? brl(now.glosa) : `${pct(share * 100)} do faturado`,
      current: share === null ? null : share * 100,
      previous: shareBefore === null ? null : shareBefore * 100,
      variation: { ...monthRef, mode: "abs", unit: " p.p.", higherIsBetter: false },
      target: gTarget === null ? targetText(gConfig, month, pct) : `Até ${pct(gTarget)} do faturado`,
      status: missing(now.glosa),
      waiting: share === null || gTarget === null,
      below: gOver,
      triggered: gOver,
      reason: now.glosa !== null && share === null ? needsBilling : null,
      entry: { key: "glosa", label: "Valor glosado no mês", unit: "R$", value: now.glosa },
    });

    const start = `${month}-01`;
    const joined = clinic ? privateMonth(clinic.contracts, start, period.window?.end ?? start).joined : null;
    const joinedBefore = clinic
      ? privateMonth(clinic.contracts, `${previousMonth}-01`, addCalendarDays(start, -1)).joined
      : null;
    const cConfig = configs.get("custo_particular");
    const cTarget = targetFor(cConfig, month).current;
    const cost = ratio(now.gasto_anuncios, joined);
    const custo = row({
      key: "custo_particular",
      name: "Custo por particular novo",
      value: now.gasto_anuncios === null ? null : cost === null ? `${brl(now.gasto_anuncios)} em anúncios` : brl(cost),
      current: cost,
      previous: ratio(before.gasto_anuncios, joinedBefore),
      variation: { ...monthRef, higherIsBetter: false },
      target: `Até ${targetText(cConfig, month, brl)}`,
      status: missing(now.gasto_anuncios),
      waiting: cost === null || cTarget === null,
      below: cost !== null && cTarget !== null && cost > cTarget,
      triggered: cost !== null && !!cConfig?.trigger_value && cost > cConfig.trigger_value,
      reason:
        now.gasto_anuncios === null || joined === null
          ? null
          : joined === 0
            ? "Nenhum particular novo no mês para dividir o gasto."
            : `${joined} ${joined === 1 ? "particular novo" : "particulares novos"} no mês`,
      entry: { key: "gasto_anuncios", label: "Gasto com anúncios no mês", unit: "R$", value: now.gasto_anuncios },
    });

    const pConfig = configs.get("folha_variavel");
    const pTarget = targetFor(pConfig, month).current;
    const pBelow = now.folha_variavel !== null && pTarget !== null && now.folha_variavel < pTarget;
    const folha = row({
      key: "folha_variavel",
      name: "Parte variável da folha",
      value: now.folha_variavel === null ? null : pct(now.folha_variavel),
      current: now.folha_variavel,
      previous: before.folha_variavel,
      variation: { ...monthRef, mode: "abs", unit: " p.p." },
      target: targetText(pConfig, month, pct),
      status: missing(now.folha_variavel),
      waiting: pTarget === null,
      below: pBelow,
      triggered: pBelow,
      entry: { key: "folha_variavel", label: "Parte da folha paga como variável", unit: "%", value: now.folha_variavel },
    });
    return [faturado, iasep, glosa, custo, folha];
  }
}

function byUrgency(rows: IndicatorRow[]): IndicatorRow[] {
  return [...rows].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
}

/** Aceita "80.000", "80000,50" e "R$ 80.000,50". null = vazio (apaga); undefined = não é número válido. */
export function parseEntry(raw: string, unit: "R$" | "%"): number | null | undefined {
  const text = raw.replace(/R\$|%|\s/g, "");
  if (!text) return null;
  let normalized: string;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)) normalized = text.replace(/\./g, "").replace(",", ".");
  else if (/^\d+([.,]\d{1,2})?$/.test(text)) normalized = text.replace(",", ".");
  else return undefined;
  const value = Number(normalized);
  if (value > (unit === "%" ? 100 : 99_999_999)) return undefined;
  return value;
}
