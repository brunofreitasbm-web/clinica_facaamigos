import type { SessionWithoutGuide } from "./sessions-without-guide";
import { formatPhoneDisplay } from "@/lib/whatsapp-leads-view";
import type { DirectPatientAwaitingPlan } from "@/lib/direct-patient-queue-pure";
import type { getPendingPatients } from "@/lib/patient-stage";
import type { listOverdueSessionNotes } from "@/lib/session-note-pending";
import { CATEGORY_LABEL } from "./queue-config";
import type { PendingQueueItem } from "./types";
import type { PendingRegistrationDraft } from "./draft-types";
import { draftDetail } from "./draft-facts";
import type { ExpiringAuthorization } from "./expiring-guides";
import type { ExpiredDocument } from "./expired-documents";
import type { UnansweredInteressado } from "./unanswered-interessados";
import type { AutoFaltaPendingReason } from "./auto-faltas";
import type { PendingRescheduleRequest } from "./reschedule-requests";
import type { AuthorizationRenewalRequest } from "./renewal-requests";
import type { UnconfirmedCheckin } from "./unconfirmed-checkins";

type PendingPatient = Awaited<ReturnType<typeof getPendingPatients>>[number];
type OverdueNote = Awaited<ReturnType<typeof listOverdueSessionNotes>>[number];

export type QueueSources = {
  expiringAuths: ExpiringAuthorization[];
  pendingPatients: PendingPatient[];
  overdueNotes: OverdueNote[];
  expiredDocuments: ExpiredDocument[];
  unansweredInteressados: UnansweredInteressado[];
  autoFaltas: AutoFaltaPendingReason[];
  rescheduleRequests: PendingRescheduleRequest[];
  renewalRequests: AuthorizationRenewalRequest[];
  pendingRegistrationDrafts: PendingRegistrationDraft[];
  unconfirmedCheckins: UnconfirmedCheckin[];
  directPatients: DirectPatientAwaitingPlan[];
  sessionsWithoutGuide: SessionWithoutGuide[];
};

const pt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const civilPt = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("pt-BR");
const patientHref = (patientId: string) => `/recepcao/pacientes/${patientId}`;

function expiringItems(auths: ExpiringAuthorization[]): PendingQueueItem[] {
  const expiring = auths.filter((a) => a.reason === "vencendo").sort((a, b) => a.validTo.localeCompare(b.validTo));
  const lowBalance = auths
    .filter((a) => a.reason === "poucas_sessoes")
    .sort((a, b) => a.sessionsAuthorized - a.sessionsUsed - (b.sessionsAuthorized - b.sessionsUsed));
  return [
    ...expiring.map((g): PendingQueueItem => ({
      id: g.id ? `guia-vence-${g.id}` : `guia-vence-${g.patientId}-${g.validTo}`,
      category: "guia_vencendo",
      categoryLabel: CATEGORY_LABEL.guia_vencendo,
      patientId: g.patientId,
      patientName: g.patientName,
      detail: `${g.insurerName} · vence em ${civilPt(g.validTo)}`,
      urgencyLabel: g.validTo,
      href: patientHref(g.patientId),
    })),
    ...lowBalance.map((g): PendingQueueItem => ({
      id: g.id ? `guia-poucas-${g.id}` : `guia-poucas-${g.patientId}-${g.validTo}`,
      category: "guia_poucas_sessoes",
      categoryLabel: CATEGORY_LABEL.guia_poucas_sessoes,
      patientId: g.patientId,
      patientName: g.patientName,
      detail: `${g.insurerName} · ${g.sessionsUsed} de ${g.sessionsAuthorized} sessões usadas`,
      urgencyLabel: `${g.sessionsAuthorized - g.sessionsUsed} restantes`,
      href: patientHref(g.patientId),
    })),
  ];
}

function incompleteRegistrationItems(patients: PendingPatient[], directPatientIds: Set<string>): PendingQueueItem[] {
  return patients
    .filter((x) => !directPatientIds.has(x.id))
    .map((p) => ({
      id: `cadastro-${p.id}`,
      category: "cadastro_incompleto",
      categoryLabel: CATEGORY_LABEL.cadastro_incompleto,
      patientId: p.id,
      patientName: p.full_name,
      patientStatus: p.status,
      detail: `Parado há ${p.daysSinceCreated} dia(s)`,
      urgencyLabel: `${p.daysSinceCreated}d`,
      // Interessado não tem prontuário (nem aparece em Pacientes): a ação de guia fica no próprio item.
      href: p.status === "interessado" ? "/recepcao/pacientes/pendencias" : patientHref(p.id),
    }));
}

function overdueNoteItems(notes: OverdueNote[]): PendingQueueItem[] {
  return notes.map((n) => ({
    id: `evolucao-${n.appointmentId}`,
    category: "evolucao_atrasada",
    categoryLabel: CATEGORY_LABEL.evolucao_atrasada,
    patientId: null,
    patientName: n.patientName,
    detail: `${n.therapistName} · sessão de ${pt(n.startsAt)}`,
    urgencyLabel: `${n.hoursOverdue}h atrasada`,
    href: `/recepcao`,
  }));
}

function expiredDocumentItems(documents: ExpiredDocument[]): PendingQueueItem[] {
  return documents
    .sort((a, b) => b.daysExpired - a.daysExpired)
    .map((d) => ({
      id: `documento-${d.patientId}-${d.categoryLabel}-${d.validUntil}`,
      category: "documento_vencido",
      categoryLabel: CATEGORY_LABEL.documento_vencido,
      patientId: d.patientId,
      patientName: d.patientName,
      detail: `${d.categoryLabel} · venceu em ${civilPt(d.validUntil)}`,
      urgencyLabel: `${d.daysExpired}d vencido`,
      href: patientHref(d.patientId),
    }));
}

function unansweredItems(leads: UnansweredInteressado[]): PendingQueueItem[] {
  return leads.map((l) => ({
    id: `interessado-${l.patientId}`,
    category: "interessado_sem_retorno",
    categoryLabel: CATEGORY_LABEL.interessado_sem_retorno,
    patientId: l.patientId,
    patientName: l.patientName,
    detail: `Cadastrado há ${l.minutesWaiting} min sem retorno`,
    urgencyLabel: `${l.minutesWaiting}min`,
    href: "/recepcao/pacientes?filtro=pendencias",
  }));
}

function autoFaltaItems(faltas: AutoFaltaPendingReason[]): PendingQueueItem[] {
  return faltas
    .sort((a, b) => b.minutesAgo - a.minutesAgo)
    .map((f) => ({
      id: `falta-auto-${f.appointmentId}`,
      category: "falta_sem_motivo",
      categoryLabel: CATEGORY_LABEL.falta_sem_motivo,
      patientId: f.patientId,
      patientName: f.patientName,
      detail: `Sessão de ${new Date(f.startsAt).toLocaleString("pt-BR")} sem check-in`,
      urgencyLabel: `${f.minutesAgo}min`,
      href: patientHref(f.patientId),
      appointmentId: f.appointmentId,
    }));
}

function sessionWithoutGuideItems(sessions: SessionWithoutGuide[]): PendingQueueItem[] {
  return sessions.map((s) => ({
    id: `sem-guia-${s.appointmentId}`,
    category: "sessao_sem_guia",
    categoryLabel: CATEGORY_LABEL.sessao_sem_guia,
    patientId: s.patientId,
    patientName: s.patientName,
    detail: `Sessão de ${pt(s.startsAt)} fora do faturamento`,
    urgencyLabel: pt(s.startsAt),
    href: patientHref(s.patientId),
    appointmentId: s.appointmentId,
  }));
}

function rescheduleItems(requests: PendingRescheduleRequest[]): PendingQueueItem[] {
  return requests.map((r) => ({
    id: `remarcacao-${r.id}`,
    category: "remarcacao_solicitada",
    categoryLabel: CATEGORY_LABEL.remarcacao_solicitada,
    patientId: r.patientId,
    patientName: r.patientName,
    detail: r.message,
    urgencyLabel: pt(r.createdAt),
    href: patientHref(r.patientId),
    rescheduleRequestId: r.id,
  }));
}

function renewalItems(requests: AuthorizationRenewalRequest[]): PendingQueueItem[] {
  return requests.map((r) => ({
    id: `renovacao-${r.id}`,
    category: "renovacao_solicitada",
    categoryLabel: CATEGORY_LABEL.renovacao_solicitada,
    patientId: r.patientId,
    patientName: r.patientName,
    detail: `${r.insurerName} · ${r.status === "solicitada_convenio" ? "solicitada ao plano de saúde" : "aguardando início"}`,
    urgencyLabel: pt(r.createdAt),
    href: patientHref(r.patientId),
    renewalRequestId: r.id,
    renewalPending: r.pendingGuide ? { ...r.pendingGuide, insurerName: r.insurerName } : undefined,
  }));
}

function draftItems(drafts: PendingRegistrationDraft[]): PendingQueueItem[] {
  return drafts.map((d) => ({
    id: `cadastro-ia-${d.id}`,
    category: "cadastro_assistido_ia",
    categoryLabel: CATEGORY_LABEL.cadastro_assistido_ia,
    patientId: d.patientId,
    patientName: d.patientName ?? (d.sourcePhone ? formatPhoneDisplay(d.sourcePhone) : "Número novo"),
    detail: draftDetail(d),
    urgencyLabel: pt(d.createdAt),
    href: `/recepcao/pre-cadastros/${d.id}`,
    draftId: d.id,
    draft: d,
  }));
}

function directPatientItems(patients: DirectPatientAwaitingPlan[]): PendingQueueItem[] {
  return patients.map((p) => ({
    id: `paciente-plano-${p.patientId}`,
    category: "paciente_aguardando_plano",
    categoryLabel: CATEGORY_LABEL.paciente_aguardando_plano,
    patientId: p.patientId,
    patientName: p.patientName,
    patientStatus: "avaliacao",
    detail: p.planKnown ? `${p.planLabel} · falta a guia autorizada` : "Plano a definir",
    urgencyLabel: pt(p.createdAt),
    href: `/recepcao/fila?item=${encodeURIComponent(`paciente-plano-${p.patientId}`)}`,
    directPatient: p,
  }));
}

function checkinItems(checkins: UnconfirmedCheckin[]): PendingQueueItem[] {
  return checkins
    .sort((a, b) => b.minutesWaiting - a.minutesWaiting)
    .map((c) => ({
      id: `chegada-${c.id}`,
      category: "chegada_nao_confirmada",
      categoryLabel: CATEGORY_LABEL.chegada_nao_confirmada,
      patientId: c.patientId,
      patientName: c.patientName,
      detail: `Senha ${c.ticketLabel} · aguardando na recepção`,
      urgencyLabel: `${c.minutesWaiting}min`,
      href: `/recepcao/chegadas`,
    }));
}

/** Junta as categorias na ordem de blocos da fila (a ordem de exibição é a de saída, não uma urgência global). */
export function buildQueueItems(s: QueueSources): PendingQueueItem[] {
  // Quem já é item da Fila de entrada não repete como "cadastro incompleto" depois de 3 dias parado.
  const directPatientIds = new Set(s.directPatients.map((p) => p.patientId));
  return [
    ...expiringItems(s.expiringAuths),
    ...incompleteRegistrationItems(s.pendingPatients, directPatientIds),
    ...overdueNoteItems(s.overdueNotes),
    ...expiredDocumentItems(s.expiredDocuments),
    ...unansweredItems(s.unansweredInteressados),
    ...autoFaltaItems(s.autoFaltas),
    ...sessionWithoutGuideItems(s.sessionsWithoutGuide),
    ...rescheduleItems(s.rescheduleRequests),
    ...renewalItems(s.renewalRequests),
    ...draftItems(s.pendingRegistrationDrafts),
    ...directPatientItems(s.directPatients),
    ...checkinItems(s.unconfirmedCheckins),
  ];
}
