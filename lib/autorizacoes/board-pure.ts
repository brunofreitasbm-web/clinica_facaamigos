// lib/autorizacoes/board-pure.ts
//
// Área "Autorizações" da recepção (app/recepcao/autorizacoes): todos os
// pacientes do plano que o robô do portal atende, a situação de cada terapia
// (guia em dia, renovar, robô enviando, aguardando o plano…) e o próximo passo.
// Sem imports com alias `@/` (testável com `node --test`).

import { LOW_BALANCE_THRESHOLD } from "../expiring-guides-pure.ts";
import { isFinalSituation, planItemFor, type PlanCheck, type PortalRobotStatus } from "../portal-robot-pure.ts";

/** A guia vence em até tantos dias → hora de renovar (o pedido sai no fim do mês anterior). */
export const RENEW_WINDOW_DAYS = 15;

export type BoardGuide = {
  id: string;
  procedureCode: string;
  status: "pendente" | "ativa" | "esgotada" | "vencida" | "negada";
  guideNumber: string | null;
  sessionsAuthorized: number;
  sessionsUsed: number;
  validFrom: string;
  validTo: string;
  requestedAt: string | null;
  createdAt: string;
  previousId: string | null;
};

export type BoardRobotJob = {
  id: string;
  authorizationId: string | null;
  status: PortalRobotStatus;
  mode: "simular" | "autorizar";
  /** Nº da guia do prestador que o portal devolveu no envio. */
  portalGuideNumber: string | null;
  portalStatus: string | null;
  requestedAt: string;
  finishedAt: string | null;
  /** Códigos das terapias que foram no pedido (uma guia SP/SADT leva todas juntas). */
  procedureCodes: string[];
  /** O que o robô leu no portal sobre a resposta do plano (Pesquisar Guias → Detalhes). */
  planCheck?: PlanCheck | null;
  /** O robô registrou a resposta sozinho (guias gravadas), se não foi desfeito. */
  autoRegistered?: { at: string; ids: string[] } | null;
};

export type BoardPatientInput = {
  patientId: string;
  name: string;
  cardNumber: string | null;
  guides: BoardGuide[];
  jobs: BoardRobotJob[];
  /** Paciente ainda em cadastro (lead/avaliação): sem guia, o próximo passo é o primeiro pedido. */
  isNew?: boolean;
};

export type BoardGroup = "agir" | "renovar" | "aguardando" | "em_dia";

/**
 * Abas da área (pedido da recepção em 12/2026):
 *  - Pacientes: todos os pacientes do plano, de A a Z — é abrindo o paciente que se pede
 *    renovação ou terapia nova;
 *  - Aguardando o plano: robô trabalhando ou guia enviada sem resposta;
 *  - Plano respondeu: o robô leu a resposta no portal e falta a recepção conferir e registrar.
 */
export type BoardTab = "pacientes" | "aguardando" | "respondeu";

export const BOARD_TABS: readonly { key: BoardTab; label: string; hint: string }[] = [
  { key: "pacientes", label: "Pacientes", hint: "Todos os pacientes do plano, de A a Z." },
  { key: "aguardando", label: "Aguardando o plano", hint: "Enviadas ao plano ou com o robô trabalhando." },
  { key: "respondeu", label: "Plano respondeu", hint: "O robô leu a resposta no portal: confira e registre." },
];

function answeredLines(item: BoardItem): BoardLine[] {
  return item.lines.filter((l) => l.step.kind === "plano_respondeu");
}

/** Abas de trabalho em que o paciente aparece (pode ser mais de uma: uma terapia respondida e outra esperando). */
export function tabsOf(item: BoardItem): Exclude<BoardTab, "pacientes">[] {
  const tabs: Exclude<BoardTab, "pacientes">[] = [];
  if (answeredLines(item).length > 0) tabs.push("respondeu");
  if (waitingLines(item).length > 0) tabs.push("aguardando");
  return tabs;
}

/** Terapia cujo pedido está com o robô (trabalhando) ou com o plano (enviada, sem resposta). */
const WAITING_KINDS: ReadonlySet<string> = new Set(["robo_trabalhando", "aguardando_plano", "robo_verificar"]);

function waitingLines(item: BoardItem): BoardLine[] {
  return item.lines.filter((l) => WAITING_KINDS.has(l.step.kind));
}

/**
 * "aguardando" quando alguma terapia está com o robô ou com o plano, mesmo que outra
 * terapia do paciente peça ação — a aba é a lista completa do que está fora da clínica.
 */
export function tabOf(item: BoardItem): Exclude<BoardTab, "pacientes"> | null {
  return tabsOf(item)[0] ?? null;
}

/** Quando o robô leu a resposta mais antiga ainda sem registro (ISO), ou null. */
function answeredSince(item: BoardItem): string | null {
  const times = answeredLines(item).flatMap((l) => (l.lastJob?.planCheck ? [l.lastJob.planCheck.checkedAt] : []));
  return times.length > 0 ? times.sort()[0] : null;
}

/** Desde quando o pedido mais antigo do paciente está com o robô/plano (ISO), ou null. */
export function waitingSince(item: BoardItem): string | null {
  const times = waitingLines(item).flatMap((l) => (l.lastJob ? [l.lastJob.finishedAt ?? l.lastJob.requestedAt] : []));
  return times.length > 0 ? times.sort()[0] : null;
}

/**
 * O que a linha da lista mostra. Em "Aguardando o plano", a terapia que espera (a mais antiga);
 * `also` traz o que o paciente ainda pede de ação, quando há.
 */
export function rowStep(item: BoardItem, tab: BoardTab): { step: LineStep; also: LineStep | null } {
  if (tab === "respondeu") {
    const answered = answeredLines(item);
    const extra = answered.length > 1 ? ` (+${answered.length - 1} terapia${answered.length > 2 ? "s" : ""})` : "";
    return { step: { ...(answered[0]?.step ?? item.step), text: `${(answered[0]?.step ?? item.step).text}${extra}` }, also: null };
  }
  if (tab !== "aguardando") return { step: item.step, also: null };
  const waiting = waitingLines(item).sort((a, b) =>
    (a.lastJob?.finishedAt ?? a.lastJob?.requestedAt ?? "").localeCompare(b.lastJob?.finishedAt ?? b.lastJob?.requestedAt ?? ""),
  );
  const step = waiting[0]?.step ?? item.step;
  return { step, also: item.group === "agir" || item.group === "renovar" ? item.step : null };
}

const GROUP_RANK: Record<BoardGroup, number> = { agir: 0, renovar: 1, aguardando: 2, em_dia: 3 };

/** O que a linha pede, em ordem de urgência; decide grupo, texto e botão principal. */
export type LineStepKind =
  | "robo_confirmar" // robô parou no resumo e espera a recepção
  | "robo_erro" // robô não conseguiu enviar
  | "robo_verificar" // robô clicou em Autorizar e não leu a resposta
  | "plano_negou" // última renovação negada
  | "enviar_robo" // renovação pedida, ainda não mandada ao plano
  | "sem_guia" // guia vencida/esgotada, sem renovação
  | "renovar" // guia vigente vencendo ou acabando
  | "robo_trabalhando" // pedido na fila ou em andamento
  | "plano_respondeu" // robô leu a resposta no portal: conferir e registrar
  | "aguardando_plano" // enviada ao plano pelo robô
  | "em_dia";

export type LineStep = {
  kind: LineStepKind;
  group: BoardGroup;
  text: string;
  tone: "danger" | "warning" | "info" | "ok";
  /** Guia "pendente" (renovação) a que o robô e a resposta do plano se referem. */
  pendingId: string | null;
  /** Guia de onde sai a renovação (a vigente ou a última vencida). */
  renewFromId: string | null;
};

export type BoardLine = {
  procedureCode: string;
  current: BoardGuide | null;
  pending: BoardGuide | null;
  lastJob: BoardRobotJob | null;
  /** Último pedido ao robô que levou esta terapia (histórico da linha), cancelados fora. */
  lastRequest: BoardRobotJob | null;
  step: LineStep;
};

export type BoardItem = {
  patientId: string;
  name: string;
  cardNumber: string | null;
  lines: BoardLine[];
  /** A linha mais urgente decide onde o paciente aparece. */
  group: BoardGroup;
  step: LineStep;
  /**
   * Guia pendente a que o único "Enviar pelo robô" do paciente se refere. O pedido leva
   * todas as terapias juntas, então o painel tem um robô só, não um por terapia.
   */
  robotTargetId: string | null;
};

/** Guia enviada ao plano pelo robô, ainda sem resposta — o que o robô vai conferir no portal. */
export type PlanCheckCandidate = {
  patientId: string;
  patientName: string;
  procedureCode: string;
  authorizationId: string;
  portalGuideNumber: string | null;
  sentAt: string;
};

const DAY_MS = 86_400_000;

function dayNumber(iso: string): number {
  return Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS);
}

/** "2026-12-24" → "24/12". */
export function shortDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function byNewest<T extends { createdAt: string }>(a: T, b: T): number {
  return b.createdAt.localeCompare(a.createdAt);
}

function lineStep(current: BoardGuide | null, pending: BoardGuide | null, lastNegada: BoardGuide | null, job: BoardRobotJob | null, today: string): LineStep {
  const base = { pendingId: pending?.id ?? null, renewFromId: current?.id ?? null };

  if (pending) {
    const s = job?.status;
    if (s === "aguardando_confirmacao") return { ...base, kind: "robo_confirmar", group: "agir", tone: "danger", text: "Robô parou no resumo: confirmar envio" };
    if (s === "erro") return { ...base, kind: "robo_erro", group: "agir", tone: "danger", text: "Robô não conseguiu enviar: ver motivo" };
    if (s === "verificar" && job) {
      // O robô clicou em Autorizar mas não leu a resposta: ele mesmo confere no portal (Pesquisa de Guias).
      if (job.planCheck?.situation === "nao_encontrada") {
        return { ...base, kind: "robo_verificar", group: "agir", tone: "danger", text: "O robô não achou a guia no portal: conferir" };
      }
      return { ...base, kind: "robo_verificar", group: "aguardando", tone: "info", text: "Enviada ao plano · o robô vai confirmar no portal" };
    }
    if (s === "na_fila" || s === "em_andamento" || s === "confirmado") {
      return { ...base, kind: "robo_trabalhando", group: "aguardando", tone: "info", text: s === "na_fila" ? "Na fila do robô" : "Robô enviando ao plano" };
    }
    if (s === "enviado" && job) {
      const check = job.planCheck;
      if (check && isFinalSituation(check.situation)) {
        return { ...base, kind: "plano_respondeu", group: "agir", ...answerText(check, pending.procedureCode) };
      }
      const guide = job.portalGuideNumber ? ` · guia ${job.portalGuideNumber}` : "";
      const lido = portalSituation(check);
      if (lido && check) {
        return { ...base, kind: "aguardando_plano", group: "aguardando", tone: "info", text: `${lido} · conferido em ${shortDate(check.checkedAt.slice(0, 10))}${guide}` };
      }
      const seen = check?.situation === "nao_encontrada" ? " · o robô não achou no portal" : "";
      return { ...base, kind: "aguardando_plano", group: "aguardando", tone: "info", text: `Enviada ao plano em ${shortDate((job.finishedAt ?? job.requestedAt).slice(0, 10))}${guide}${seen}` };
    }
    // Sem pedido, só simulado ou cancelado: falta mandar ao plano.
    const what = pending.previousId || current ? "Renovação pedida" : "Terapia nova pedida";
    return { ...base, kind: "enviar_robo", group: "agir", tone: "warning", text: `${what}: enviar ao plano` };
  }

  if (lastNegada && (!current || lastNegada.createdAt > current.createdAt || current.status !== "ativa")) {
    return { pendingId: null, renewFromId: lastNegada.previousId ?? current?.id ?? null, kind: "plano_negou", group: "agir", tone: "danger", text: "Plano negou a renovação" };
  }

  if (!current) return { ...base, kind: "sem_guia", group: "renovar", tone: "danger", text: "Sem guia registrada" };

  if (current.status !== "ativa" || current.validTo < today) {
    const why = current.status === "esgotada" ? "sessões acabaram" : `venceu em ${shortDate(current.validTo)}`;
    return { ...base, kind: "sem_guia", group: "renovar", tone: "danger", text: `Sem guia vigente: ${why}` };
  }

  const left = current.sessionsAuthorized - current.sessionsUsed;
  const daysLeft = dayNumber(current.validTo) - dayNumber(today);
  if (left <= LOW_BALANCE_THRESHOLD) {
    return { ...base, kind: "renovar", group: "renovar", tone: "warning", text: left <= 0 ? "Renovar: sessões acabaram" : `Renovar: ${left === 1 ? "resta 1 sessão" : `restam ${left} sessões`}` };
  }
  if (daysLeft <= RENEW_WINDOW_DAYS) {
    return { ...base, kind: "renovar", group: "renovar", tone: "warning", text: `Renovar: vence em ${shortDate(current.validTo)}` };
  }
  return { ...base, kind: "em_dia", group: "em_dia", tone: "ok", text: `Em dia até ${shortDate(current.validTo)} · ${left} de ${current.sessionsAuthorized} sessões` };
}

/** Situação ainda sem resposta lida no portal ("EM ANÁLISE" → "Em análise no plano"), ou null. */
export function portalSituation(check: PlanCheck | null | undefined): string | null {
  if (!check || check.situation !== "pendente" || !check.portalText?.trim()) return null;
  const t = check.portalText.trim().toLowerCase();
  return `${t.charAt(0).toUpperCase()}${t.slice(1)} no plano`;
}

/** O que o plano respondeu para esta terapia, lido pelo robô no portal. */
function answerText(check: PlanCheck, procedureCode: string): Pick<LineStep, "text" | "tone"> {
  if (check.situation === "negada" || check.situation === "cancelada") {
    return { tone: "danger", text: `Plano ${check.situation === "negada" ? "negou" : "cancelou"} a guia: conferir` };
  }
  const item = planItemFor(check, procedureCode);
  if (!item) return { tone: "warning", text: "Plano respondeu: conferir" };
  if (item.authorized <= 0 || item.canceled) return { tone: "danger", text: "Plano não autorizou esta terapia: conferir" };
  return { tone: "warning", text: `Plano autorizou ${item.authorized} de ${item.requested} sessões: conferir` };
}

/** Situação de um paciente: uma linha por terapia (código), a mais urgente decide o grupo. */
export function buildBoardItem(input: BoardPatientInput, today: string): BoardItem {
  const codes = [...new Set(input.guides.map((g) => g.procedureCode))].sort();
  const jobsNewest = [...input.jobs].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const lines: BoardLine[] = codes.map((code) => {
    const guides = input.guides.filter((g) => g.procedureCode === code).sort(byNewest);
    const pending = guides.find((g) => g.status === "pendente") ?? null;
    const current =
      guides.find((g) => g.status === "ativa") ?? guides.find((g) => g.status === "vencida" || g.status === "esgotada") ?? null;
    const lastNegada = guides.find((g) => g.status === "negada") ?? null;
    const guideIds = new Set(guides.map((g) => g.id));
    const digits = code.replace(/\D/g, "");
    const carries = (j: BoardRobotJob) => j.procedureCodes.includes(digits) || (j.authorizationId !== null && guideIds.has(j.authorizationId));
    // Pedido do pendente: o feito para ele ou um pedido posterior que levou esta terapia junto.
    const lastJob = pending
      ? (jobsNewest.find((j) => j.authorizationId === pending.id || (j.procedureCodes.includes(digits) && j.requestedAt >= pending.createdAt)) ?? null)
      : null;
    const lastRequest = jobsNewest.find((j) => j.status !== "cancelado" && carries(j)) ?? null;
    return { procedureCode: code, current, pending, lastJob, lastRequest, step: lineStep(current, pending, lastNegada, lastJob, today) };
  });

  const base = { patientId: input.patientId, name: input.name, cardNumber: input.cardNumber, lines };
  if (lines.length === 0) {
    const step: LineStep = input.isNew
      ? { kind: "sem_guia", group: "agir", tone: "warning", text: "Cadastro novo: fazer o primeiro pedido", pendingId: null, renewFromId: null }
      : { kind: "sem_guia", group: "renovar", tone: "danger", text: "Sem guia registrada", pendingId: null, renewFromId: null };
    return { ...base, group: step.group, step, robotTargetId: null };
  }

  const worst = [...lines].sort((a, b) => GROUP_RANK[a.step.group] - GROUP_RANK[b.step.group])[0];
  return { ...base, group: worst.step.group, step: worst.step, robotTargetId: robotTarget(lines) };
}

const ROBOT_BUSY: ReadonlySet<LineStepKind> = new Set(["robo_confirmar", "robo_erro", "robo_verificar", "robo_trabalhando"]);

/**
 * Qual pendente o "Enviar pelo robô" do paciente usa: o do pedido que o robô está tocando (para
 * confirmar/ver erro); senão o que falta mandar ao plano, de preferência o da última simulação.
 */
function robotTarget(lines: BoardLine[]): string | null {
  const pendingIds = new Set(lines.flatMap((l) => (l.pending ? [l.pending.id] : [])));
  const jobTarget = (l: BoardLine) =>
    l.lastJob?.authorizationId && pendingIds.has(l.lastJob.authorizationId) ? l.lastJob.authorizationId : (l.pending?.id ?? null);
  const busy = lines.find((l) => ROBOT_BUSY.has(l.step.kind));
  if (busy) return jobTarget(busy);
  const toSend = lines.filter((l) => l.step.kind === "enviar_robo");
  if (toSend.length === 0) return null;
  const simulated = toSend.filter((l) => l.lastJob).sort((a, b) => b.lastJob!.requestedAt.localeCompare(a.lastJob!.requestedAt))[0];
  return simulated ? jobTarget(simulated) : toSend[0].pending!.id;
}

/** Como o último pedido ao robô terminou, em palavras da recepção (histórico da terapia). */
export function requestOutcome(job: BoardRobotJob): string {
  switch (job.status) {
    case "simulado":
      return "simulação (nada enviado)";
    case "enviado":
      return job.portalGuideNumber ? `enviado ao plano · guia ${job.portalGuideNumber}` : "enviado ao plano";
    case "erro":
      return "o robô não conseguiu enviar";
    case "verificar":
      return "conferir no portal se foi enviado";
    case "aguardando_confirmacao":
      return "esperando sua confirmação";
    case "na_fila":
      return "na fila do robô";
    case "cancelado":
      return "cancelado";
    default:
      return "robô enviando";
  }
}

export function countByTab(items: BoardItem[], query = ""): Record<BoardTab, number> {
  const counts: Record<BoardTab, number> = { pacientes: 0, aguardando: 0, respondeu: 0 };
  for (const i of filterBoard(items, query)) {
    counts.pacientes++;
    for (const tab of tabsOf(i)) counts[tab]++;
  }
  return counts;
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Busca por nome (sem acento) ou carteirinha (só dígitos), dentro da aba. */
export function filterBoard(items: BoardItem[], query: string, tab: BoardTab = "pacientes"): BoardItem[] {
  const q = normalize(query.trim());
  const digits = q.replace(/\D/g, "");
  return items.filter(
    (i) =>
      (tab === "pacientes" || tabsOf(i).includes(tab)) &&
      (!q || normalize(i.name).includes(q) || (digits.length >= 3 && (i.cardNumber ?? "").replace(/\D/g, "").includes(digits))),
  );
}

/** Pacientes: A a Z. Aguardando o plano: quem espera há mais tempo primeiro, depois A a Z. */
export function sortBoard(items: BoardItem[], tab: BoardTab = "pacientes"): BoardItem[] {
  const byName = (a: BoardItem, b: BoardItem) => a.name.localeCompare(b.name, "pt-BR");
  if (tab === "pacientes") return [...items].sort(byName);
  const since = tab === "respondeu" ? answeredSince : waitingSince;
  return [...items].sort((a, b) => (since(a) ?? "9").localeCompare(since(b) ?? "9") || byName(a, b));
}

/**
 * Guias que o robô mandou ao plano e ainda esperam resposta, as mais antigas
 * primeiro. É a lista que o robô vai consultar no portal para marcar
 * autorizada/negada (docs/portal-robot.md, "Conferência automática").
 */
export function planCheckCandidates(items: BoardItem[]): PlanCheckCandidate[] {
  const out: PlanCheckCandidate[] = [];
  for (const item of items) {
    for (const line of item.lines) {
      if (line.step.kind !== "aguardando_plano" || !line.pending || !line.lastJob) continue;
      out.push({
        patientId: item.patientId,
        patientName: item.name,
        procedureCode: line.procedureCode,
        authorizationId: line.pending.id,
        portalGuideNumber: line.lastJob.portalGuideNumber,
        sentAt: line.lastJob.finishedAt ?? line.lastJob.requestedAt,
      });
    }
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

// ---------------------------------------------------------------- painel do paciente por pedido
//
// Pedido da recepção (12/2026): o painel do paciente mostra PEDIDOS, não terapias soltas.
// Uma guia autorizada é um pedido (as terapias com o mesmo nº de guia juntas); cada envio do
// robô é um pedido com as terapias que foram nele; o que ainda não foi enviado é o pedido "em
// preparo". Terapia nova só entra pelo formulário do robô.

export type OrderKind = "guia" | "preparo" | "robo" | "enviado" | "negado";

export type OrderEntry = {
  line: BoardLine;
  /** "guia": a guia autorizada da terapia; "pedido": o que foi pedido ao plano. */
  role: "guia" | "pedido";
  text: string;
  tone: LineStep["tone"];
};

export type BoardOrder = {
  key: string;
  /** 1 = o mais antigo. */
  number: number;
  kind: OrderKind;
  /** Data que ordena e aparece no título (ISO). */
  date: string;
  job: BoardRobotJob | null;
  guideNumber: string | null;
  entries: OrderEntry[];
  /** Guia pendente que o painel do robô deste pedido usa (preparo e robô trabalhando). */
  robotTargetId: string | null;
  /** PDF da guia TISS que o robô baixou no portal (documento do paciente), quando há. */
  tissDocumentId: string | null;
  /** A busca da guia TISS desta guia antiga foi feita e o robô não achou a guia no portal. */
  tissNotFound: boolean;
  /** Resposta registrada sozinha pelo robô neste pedido: quando, e o pedido para desfazer. */
  autoRegistered: { jobId: string; at: string } | null;
};

const SENT: ReadonlySet<string> = new Set(["enviado", "verificar"]);
const WITH_ROBOT: ReadonlySet<string> = new Set(["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado"]);

/** Pedidos do paciente, do mais novo para o mais antigo; o "em preparo" sempre em cima. */
export function buildOrders(item: BoardItem): BoardOrder[] {
  const orders = new Map<string, BoardOrder>();
  const add = (key: string, base: Omit<BoardOrder, "key" | "number" | "entries" | "tissDocumentId" | "tissNotFound" | "autoRegistered">, entry: Omit<OrderEntry, "text" | "tone">) => {
    const order: BoardOrder = orders.get(key) ?? { key, number: 0, entries: [], ...base, tissDocumentId: null, tissNotFound: false, autoRegistered: null };
    if (base.date < order.date) order.date = base.date;
    order.entries.push({ ...entry, text: "", tone: "info" });
    orders.set(key, order);
  };

  for (const line of item.lines) {
    const { pending, current, lastJob } = line;
    if (current) {
      add(
        `guia:${current.guideNumber ?? current.id}`,
        { kind: "guia", date: current.validFrom, job: null, guideNumber: current.guideNumber, robotTargetId: null },
        { line, role: "guia" },
      );
    }
    if (pending) {
      const status = lastJob?.status ?? "";
      if (lastJob && (SENT.has(status) || WITH_ROBOT.has(status))) {
        add(
          `job:${lastJob.id}`,
          { kind: SENT.has(status) ? "enviado" : "robo", date: lastJob.requestedAt, job: lastJob, guideNumber: lastJob.portalGuideNumber, robotTargetId: lastJob.authorizationId },
          { line, role: "pedido" },
        );
      } else {
        add("preparo", { kind: "preparo", date: pending.createdAt, job: null, guideNumber: null, robotTargetId: null }, { line, role: "pedido" });
      }
    } else if (!current && line.step.kind === "plano_negou") {
      add(`negado:${line.procedureCode}`, { kind: "negado", date: "", job: null, guideNumber: null, robotTargetId: null }, { line, role: "pedido" });
    }
  }

  // Preparo: o painel do robô aponta para a pendente da última simulação/erro, ou para a primeira.
  const prep = orders.get("preparo");
  if (prep) {
    const pendings = prep.entries.map((e) => e.line);
    const ids = new Set(pendings.map((l) => l.pending!.id));
    const tried = pendings
      .filter((l) => l.lastJob)
      .sort((a, b) => b.lastJob!.requestedAt.localeCompare(a.lastJob!.requestedAt))[0];
    prep.job = tried?.lastJob ?? null;
    prep.robotTargetId = tried?.lastJob?.authorizationId && ids.has(tried.lastJob.authorizationId) ? tried.lastJob.authorizationId : pendings[0].pending!.id;
  }

  // Guia TISS baixada pelo robô: no pedido enviado e, depois de registrada, na guia com o mesmo número.
  const jobs = item.lines.flatMap((l) => [l.lastJob, l.lastRequest]).filter((j): j is BoardRobotJob => Boolean(j?.planCheck?.tissDocumentId));
  for (const o of orders.values()) {
    if (o.job?.planCheck?.tissDocumentId) {
      o.tissDocumentId = o.job.planCheck.tissDocumentId;
    } else if (o.kind === "guia" && o.guideNumber) {
      const n = o.guideNumber.replace(/\D/g, "");
      const match = jobs.find((j) => [j.planCheck?.operatorGuide, j.planCheck?.password, j.portalGuideNumber].some((v) => (v ?? "").replace(/\D/g, "") === n));
      o.tissDocumentId = match?.planCheck?.tissDocumentId ?? null;
      const ids = new Set(o.entries.flatMap((e) => (e.line.current ? [e.line.current.id] : [])));
      o.tissNotFound =
        !o.tissDocumentId &&
        o.entries.some((e) => e.line.lastRequest && ids.has(e.line.lastRequest.authorizationId ?? "") && e.line.lastRequest.planCheck?.situation === "nao_encontrada");
    }
  }

  // Registrado sozinho pelo robô: a guia (ou a negativa) mostra quando e oferece "Desfazer".
  for (const o of orders.values()) {
    for (const e of o.entries) {
      const j = e.line.lastRequest;
      const reg = j?.autoRegistered;
      if (!j || !reg) continue;
      if ((e.line.current && reg.ids.includes(e.line.current.id)) || e.line.step.kind === "plano_negou") {
        o.autoRegistered = { jobId: j.id, at: reg.at };
        break;
      }
    }
  }

  const list = [...orders.values()].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  list.forEach((o, i) => (o.number = i + 1));
  const numberOfPending = new Map<string, number>();
  for (const o of list) for (const e of o.entries) if (e.role === "pedido" && e.line.pending) numberOfPending.set(e.line.pending.id, o.number);

  for (const o of list) {
    for (const e of o.entries) {
      if (e.role === "guia" && e.line.pending) {
        e.text = `Renovação no Pedido ${numberOfPending.get(e.line.pending.id) ?? "novo"}`;
        e.tone = "info";
      } else if (e.role === "guia" && e.line.step.kind === "plano_negou") {
        e.text = "Plano negou a renovação";
        e.tone = "danger";
      } else if (o.kind === "enviado" && e.line.step.kind === "aguardando_plano") {
        // O título do pedido já diz quando foi enviado e o nº da guia.
        const check = e.line.lastJob?.planCheck;
        e.text = check?.situation === "nao_encontrada" ? "O robô não achou no portal" : (portalSituation(check) ?? "Aguardando o plano");
        e.tone = "info";
      } else if (o.kind === "preparo" && e.line.step.kind === "enviar_robo") {
        e.text = "Falta enviar";
        e.tone = "warning";
      } else {
        e.text = e.line.step.text;
        e.tone = e.line.step.tone;
      }
    }
  }
  return list.sort((a, b) => Number(b.kind === "preparo") - Number(a.kind === "preparo") || b.date.localeCompare(a.date));
}

// ---------------------------------------------------------------- renovações preparadas pelo sistema

export type RenewalCandidate = { previousId: string; procedureCode: string; sessions: number };

/** Guia vencida há mais que isso não entra no "Preparar renovações" (paciente pode ter parado). */
const PREPARE_EXPIRED_DAYS = 30;

/**
 * Terapias do paciente que pedem renovação e ainda não têm pedido: guia acabando
 * ("Renovar: …") ou vencida há pouco. A renovação repete as sessões da guia atual.
 */
export function renewalCandidates(item: BoardItem, today: string): RenewalCandidate[] {
  const limit = dayNumber(today) - PREPARE_EXPIRED_DAYS;
  return item.lines.flatMap((l) => {
    if (l.pending || !l.current) return [];
    const ending = l.step.kind === "renovar";
    const recentlyExpired = l.step.kind === "sem_guia" && dayNumber(l.current.validTo) >= limit;
    if (!ending && !recentlyExpired) return [];
    return [{ previousId: l.current.id, procedureCode: l.procedureCode, sessions: l.current.sessionsAuthorized }];
  });
}
