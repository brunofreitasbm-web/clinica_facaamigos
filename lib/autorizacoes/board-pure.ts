// lib/autorizacoes/board-pure.ts
//
// Área "Autorizações" da recepção (app/recepcao/autorizacoes): todos os
// pacientes do plano que o robô do portal atende, a situação de cada terapia
// (guia em dia, renovar, robô enviando, aguardando o plano…) e o próximo passo.
// Sem imports com alias `@/` (testável com `node --test`).

import { LOW_BALANCE_THRESHOLD } from "../expiring-guides-pure.ts";
import type { PortalRobotStatus } from "../portal-robot-pure.ts";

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
};

export type BoardPatientInput = {
  patientId: string;
  name: string;
  cardNumber: string | null;
  guides: BoardGuide[];
  jobs: BoardRobotJob[];
};

export type BoardGroup = "agir" | "renovar" | "aguardando" | "em_dia";

/**
 * Abas da área (nesta ordem, pedido da recepção em 12/2026):
 *  - Pacientes: todos os pacientes do plano, de A a Z, com a situação de cada um;
 *  - Solicitação: quem precisa de pedido ao plano (renovar, terapia nova, terminar o envio do robô);
 *  - Aguardando o plano: robô trabalhando ou guia enviada sem resposta.
 * Quem está em dia aparece só em Pacientes.
 */
export type BoardTab = "pacientes" | "solicitacao" | "aguardando";

export const BOARD_TABS: readonly { key: BoardTab; label: string; hint: string }[] = [
  { key: "pacientes", label: "Pacientes", hint: "Todos os pacientes do plano, de A a Z." },
  { key: "solicitacao", label: "Solicitação", hint: "Renovar, pedir terapia nova ou terminar o envio do robô." },
  { key: "aguardando", label: "Aguardando o plano", hint: "Enviadas ao plano ou com o robô trabalhando." },
];

/** Aba de trabalho do paciente; null = em dia (só em Pacientes). */
export function tabOf(item: BoardItem): Exclude<BoardTab, "pacientes"> | null {
  if (item.group === "agir" || item.group === "renovar") return "solicitacao";
  if (item.group === "aguardando") return "aguardando";
  return null;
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
    if (s === "verificar") return { ...base, kind: "robo_verificar", group: "agir", tone: "danger", text: "Conferir no portal se a guia foi enviada" };
    if (s === "na_fila" || s === "em_andamento" || s === "confirmado") {
      return { ...base, kind: "robo_trabalhando", group: "aguardando", tone: "info", text: s === "na_fila" ? "Na fila do robô" : "Robô enviando ao plano" };
    }
    if (s === "enviado" && job) {
      const guide = job.portalGuideNumber ? ` · guia ${job.portalGuideNumber}` : "";
      return { ...base, kind: "aguardando_plano", group: "aguardando", tone: "info", text: `Enviada ao plano em ${shortDate((job.finishedAt ?? job.requestedAt).slice(0, 10))}${guide}` };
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

/** Situação de um paciente: uma linha por terapia (código), a mais urgente decide o grupo. */
export function buildBoardItem(input: BoardPatientInput, today: string): BoardItem {
  const codes = [...new Set(input.guides.map((g) => g.procedureCode))].sort();
  const lines: BoardLine[] = codes.map((code) => {
    const guides = input.guides.filter((g) => g.procedureCode === code).sort(byNewest);
    const pending = guides.find((g) => g.status === "pendente") ?? null;
    const current =
      guides.find((g) => g.status === "ativa") ?? guides.find((g) => g.status === "vencida" || g.status === "esgotada") ?? null;
    const lastNegada = guides.find((g) => g.status === "negada") ?? null;
    const jobs = pending ? input.jobs.filter((j) => j.authorizationId === pending.id) : [];
    const lastJob = jobs.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null;
    return { procedureCode: code, current, pending, lastJob, step: lineStep(current, pending, lastNegada, lastJob, today) };
  });

  if (lines.length === 0) {
    const step: LineStep = { kind: "sem_guia", group: "renovar", tone: "danger", text: "Sem guia registrada", pendingId: null, renewFromId: null };
    return { patientId: input.patientId, name: input.name, cardNumber: input.cardNumber, lines, group: step.group, step };
  }

  const worst = [...lines].sort((a, b) => GROUP_RANK[a.step.group] - GROUP_RANK[b.step.group])[0];
  return { patientId: input.patientId, name: input.name, cardNumber: input.cardNumber, lines, group: worst.step.group, step: worst.step };
}

export function countByTab(items: BoardItem[], query = ""): Record<BoardTab, number> {
  const counts: Record<BoardTab, number> = { pacientes: 0, solicitacao: 0, aguardando: 0 };
  for (const i of filterBoard(items, query)) {
    counts.pacientes++;
    const tab = tabOf(i);
    if (tab) counts[tab]++;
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
      (tab === "pacientes" || tabOf(i) === tab) &&
      (!q || normalize(i.name).includes(q) || (digits.length >= 3 && (i.cardNumber ?? "").replace(/\D/g, "").includes(digits))),
  );
}

/** Pacientes: A a Z. Nas abas de trabalho: o mais urgente primeiro, depois A a Z. */
export function sortBoard(items: BoardItem[], tab: BoardTab = "solicitacao"): BoardItem[] {
  const byName = (a: BoardItem, b: BoardItem) => a.name.localeCompare(b.name, "pt-BR");
  if (tab === "pacientes") return [...items].sort(byName);
  const toneRank = { danger: 0, warning: 1, info: 2, ok: 3 } as const;
  return [...items].sort((a, b) => toneRank[a.step.tone] - toneRank[b.step.tone] || byName(a, b));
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
