import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import {
  TEMPLATE_KEY_PREFIX,
  parseTemplateKey,
  type MissingDocumentKey,
} from "@/lib/document-request-templates";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { civilDateInTimeZone } from "@/lib/timezone";
import { getPendingPatients, CANCELLED_APPOINTMENT_STATUSES } from "@/lib/patient-stage";
import {
  pickDirectPatientsAwaitingPlan,
  type DirectPatientAwaitingPlan,
  type DirectPatientRow,
} from "@/lib/direct-patient-queue-pure";
import { listOverdueSessionNotes } from "@/lib/session-note-pending";
import { computeLeadPendencies, desiredTherapiesFromBot, isBotDatumPresent, type LeadPendencies } from "@/lib/lead-pendencies";
import { isJobInquiryLead } from "@/lib/job-inquiry-pure";
import { formatPhoneDisplay } from "@/lib/whatsapp-leads-view";
import { isMissingIntakeColumnError } from "@/lib/intake-columns-pure";
import { draftReadFilters, pickConsolidatedDraft } from "@/lib/intake-detail-pick-pure";
import { consolidateRegistrationDrafts } from "@/lib/draft-merge";
import { groupExpiringGuides, type ActiveGuide } from "@/lib/expiring-guides-pure";

type Supa = SupabaseClient<Database>;

export type PendingQueueCategory =
  | "guia_vencendo"
  | "guia_poucas_sessoes"
  | "cadastro_incompleto"
  | "evolucao_atrasada"
  | "documento_vencido"
  | "interessado_sem_retorno"
  | "falta_sem_motivo"
  | "remarcacao_solicitada"
  | "renovacao_solicitada"
  | "cadastro_assistido_ia"
  | "chegada_nao_confirmada"
  | "paciente_aguardando_plano";

export type PendingQueueItem = {
  id: string;
  category: PendingQueueCategory;
  categoryLabel: string;
  patientId: string | null;
  patientName: string;
  /** Status do cadastro quando a categoria já o conhece (ex.: cadastro_incompleto); decide se o item mostra a ação de guia. */
  patientStatus?: string | null;
  detail: string;
  urgencyLabel: string;
  href: string;
  /** Só preenchido em falta_sem_motivo — id do appointment pra ação de definir motivo/desfazer. */
  appointmentId?: string;
  /** Só preenchido em remarcacao_solicitada — id da reschedule_request pra ação de concluir. */
  rescheduleRequestId?: string;
  /** Só preenchido em renovacao_solicitada — id da linha em
   * authorization_renewal_requests, pra ação de marcar como resolvida. */
  renewalRequestId?: string;
  /** Só preenchido em renovacao_solicitada quando a guia nova já foi pedida ao plano
   * (authorizations "pendente" com previous_authorization_id) — habilita o botão "Autorizado". */
  renewalPending?: RenewalPendingGuide & { insurerName: string };
  /** Só preenchido em cadastro_assistido_ia — id do registration_drafts pra abrir a tela de validação. */
  draftId?: string;
  /**
   * Só preenchido em cadastro_assistido_ia — arquivos, dados extraídos e
   * últimas mensagens da conversa, pra fila resolver o contato sem abrir o
   * módulo de Atendimento.
   */
  draft?: PendingRegistrationDraft;
  /**
   * Dono + prazo (pending_queue_assignments) — preenchido por
   * attachQueueAssignments logo abaixo, depois que todas as categorias já
   * empurraram seus itens em `items`. Opcionais aqui de propósito: cada
   * `items.push(...)` das categorias continua sem precisar declarar esses
   * 4 campos, então uma categoria nova adicionada em paralelo por outro
   * agente não quebra por esquecer deles.
   */
  assignedToId?: string | null;
  assignedToName?: string | null;
  dueAt?: string | null;
  escalatedAt?: string | null;
  /** dueAt no passado e ainda não resolvido — cálculo em JS (não depende do cron já ter rodado). */
  overdue?: boolean;
  /**
   * Só em paciente_aguardando_plano (cadastro direto da recepção, sem rascunho de WhatsApp):
   * o que a Fila de entrada mostra sem buscar mais nada.
   */
  directPatient?: DirectPatientAwaitingPlan;
};

/**
 * Prazo padrão por categoria pra pending_queue_assignments (§9.1 "dono +
 * prazo"). Escolha documentada aqui por não existir constante de app
 * compartilhada entre SQL e TS pra isso (mesma situação de
 * ATTENDANCE_GRACE_MINUTES em auto_resolve_appointments):
 *  - interessado_sem_retorno: já é o item mais urgente da fila (só entra depois de
 *    15min sem retorno) — 1h de prazo pra não deixar o interessado esfriar.
 *  - falta_sem_motivo: precisa de contato com a família no mesmo dia — 24h.
 *  - cadastro_incompleto / evolucao_atrasada / remarcacao_solicitada:
 *    mesma janela de 24h — itens que dependem de um
 *    retorno humano rápido, mas não são tão urgentes quanto um interessado novo.
 *  - guia_vencendo / guia_poucas_sessoes / documento_vencido /
 *    renovacao_solicitada: prazos administrativos que dependem de terceiros
 *    (convênio, família trazendo documento) — 3 dias de folga antes de
 *    escalar pro supervisor.
 *  - chegada_nao_confirmada: a família já está fisicamente na clínica (ver
 *    checkin_requests, 20260908040000) — mais urgente até que interessado
 *    sem retorno, porque tem gente esperando no balcão agora, não só um
 *    contato frio. 15min de prazo casa com o degrau de escalonamento do
 *    painel de chegadas (app/recepcao/chegadas).
 */
const DUE_MINUTES_BY_CATEGORY: Record<PendingQueueCategory, number> = {
  chegada_nao_confirmada: 15,
  paciente_aguardando_plano: 24 * 60,
  interessado_sem_retorno: 60,
  falta_sem_motivo: 24 * 60,
  cadastro_incompleto: 24 * 60,
  evolucao_atrasada: 24 * 60,
  remarcacao_solicitada: 24 * 60,
  guia_vencendo: 3 * 24 * 60,
  guia_poucas_sessoes: 3 * 24 * 60,
  documento_vencido: 3 * 24 * 60,
  renovacao_solicitada: 3 * 24 * 60,
  cadastro_assistido_ia: 24 * 60,
};

const CATEGORY_LABEL: Record<PendingQueueCategory, string> = {
  guia_vencendo: "Guia vencendo",
  guia_poucas_sessoes: "Guia com poucas sessões",
  cadastro_incompleto: "Cadastro incompleto",
  evolucao_atrasada: "Evolução pendente > 24h",
  documento_vencido: "Documento vencido",
  interessado_sem_retorno: "Interessado sem retorno > 15 min",
  falta_sem_motivo: "Falta sem motivo",
  remarcacao_solicitada: "Pedido de remarcação",
  renovacao_solicitada: "Renovação de guia solicitada",
  cadastro_assistido_ia: "Contatos do WhatsApp — dados e documentos",
  chegada_nao_confirmada: "Chegada aguardando confirmação",
  paciente_aguardando_plano: "Paciente aguardando guia do plano",
};

export type ExpiringAuthorization = {
  id?: string;
  patientId: string;
  patientName: string;
  insurerName: string;
  sessionsUsed: number;
  sessionsAuthorized: number;
  validTo: string;
  reason: "vencendo" | "poucas_sessoes";
};

/**
 * Autorizações ativas vencendo em 15 dias ou com saldo ≤4 sessões (§9.3 do
 * PRD; regra em lib/expiring-guides-pure.ts). Auto-contida (busca patients/patient_insurance/authorizations
 * por conta própria) pra poder ser reusada tanto na home da recepção quanto
 * na fila completa, sem depender do que a página já tiver carregado.
 */
export async function getExpiringAuthorizations(supabase: Supa, clinicId: string): Promise<ExpiringAuthorization[]> {
  const today = civilDateInTimeZone(new Date(), CLINIC_TIMEZONE);
  const fifteenDaysStr = civilDateInTimeZone(new Date(Date.now() + 15 * 86_400_000), CLINIC_TIMEZONE);

  const { data: patients } = await supabase.from("patients").select("id, full_name").eq("clinic_id", clinicId);
  const patientIds = (patients ?? []).map((p) => p.id);
  const patientNameById = new Map((patients ?? []).map((p) => [p.id, p.full_name]));
  if (patientIds.length === 0) return [];

  const { data: patientInsurances } = await supabase
    .from("patient_insurance")
    .select("id, patient_id, insurers(name)")
    .in("patient_id", patientIds);
  const insuranceById = new Map((patientInsurances ?? []).map((pi) => [pi.id, pi]));
  const insuranceIds = (patientInsurances ?? []).map((pi) => pi.id);
  if (insuranceIds.length === 0) return [];

  const { data: activeAuths } = await supabase
    .from("authorizations")
    .select("id, patient_insurance_id, procedure_code, guide_number, sessions_used, sessions_authorized, valid_to")
    .in("patient_insurance_id", insuranceIds)
    .eq("status", "ativa");

  const guides: ActiveGuide[] = [];
  for (const auth of activeAuths ?? []) {
    const insurance = insuranceById.get(auth.patient_insurance_id);
    if (!insurance) continue;
    guides.push({
      id: auth.id,
      patientId: insurance.patient_id,
      patientName: patientNameById.get(insurance.patient_id) ?? "—",
      insurerName:
        (Array.isArray(insurance.insurers) ? insurance.insurers[0]?.name : insurance.insurers?.name) ?? "Plano de Saúde",
      procedureCode: auth.procedure_code,
      guideNumber: auth.guide_number,
      sessionsUsed: auth.sessions_used,
      sessionsAuthorized: auth.sessions_authorized,
      validTo: auth.valid_to,
    });
  }

  return groupExpiringGuides(guides, today, fifteenDaysStr).flatMap((group) =>
    group.guides.map((g) => ({
      id: g.id,
      patientId: g.patientId,
      patientName: g.patientName,
      insurerName: g.insurerName,
      sessionsUsed: g.sessionsUsed,
      sessionsAuthorized: g.sessionsAuthorized,
      validTo: g.validTo,
      reason: g.reason,
    })),
  );
}

export type AuthorizationWizardItem = {
  id: string;
  patientId: string;
  patientName: string;
  insurerName: string;
  specialty: string;
  authorizedHours: number;
  consumedHours: number;
  expiresAt: string;
  status: "regular" | "attention" | "critical";
  protocolNumber: string;
  validFrom: string;
  /**
   * Renovação já pedida ao plano: nova linha em `authorizations` com
   * status "pendente" e previous_authorization_id apontando para esta guia
   * (ver requestAuthorizationRenewal em
   * app/recepcao/pacientes/pendencias/authorization-renewal-actions.ts).
   */
  renewal: {
    id: string;
    requestedAt: string | null;
    sessionsRequested: number;
    validFrom: string;
    validTo: string;
  } | null;
};

/**
 * Busca autorizações reais cadastradas no banco para exibir no assistente de pacotes TISS
 */
export async function getAuthorizationWizardItems(
  supabase: Supa,
  clinicId: string
): Promise<AuthorizationWizardItem[]> {
  const { data: patients } = await supabase
    .from("patients")
    .select("id, full_name, birth_date")
    .eq("clinic_id", clinicId);

  const patientIds = (patients ?? []).map((p) => p.id);
  const patientById = new Map((patients ?? []).map((p) => [p.id, p]));
  if (patientIds.length === 0) return [];

  const { data: patientInsurances } = await supabase
    .from("patient_insurance")
    .select("id, patient_id, insurers(name)")
    .in("patient_id", patientIds);

  const insuranceById = new Map((patientInsurances ?? []).map((pi) => [pi.id, pi]));
  const insuranceIds = (patientInsurances ?? []).map((pi) => pi.id);
  if (insuranceIds.length === 0) return [];

  const { data: auths } = await supabase
    .from("authorizations")
    .select(
      "id, patient_insurance_id, guide_number, procedure_code, sessions_authorized, sessions_used, valid_from, valid_to, status, requested_at, previous_authorization_id",
    )
    .in("patient_insurance_id", insuranceIds)
    .in("status", ["ativa", "pendente"]);

  // Renovação pedida (pendente com guia anterior) aparece dentro da guia
  // anterior, não como pacote próprio; guia que já tem sucessora ativa sai da
  // lista — a renovação já foi resolvida.
  const pendingRenewalByPrevious = new Map<string, NonNullable<typeof auths>[number]>();
  const renewedIds = new Set<string>();
  for (const auth of auths ?? []) {
    if (!auth.previous_authorization_id) continue;
    if (auth.status === "pendente") pendingRenewalByPrevious.set(auth.previous_authorization_id, auth);
    else renewedIds.add(auth.previous_authorization_id);
  }

  const items: AuthorizationWizardItem[] = [];
  for (const auth of auths ?? []) {
    if (auth.status === "pendente" && auth.previous_authorization_id) continue;
    if (renewedIds.has(auth.id)) continue;
    const renewal = pendingRenewalByPrevious.get(auth.id);
    const insurance = insuranceById.get(auth.patient_insurance_id);
    if (!insurance) continue;
    const patient = patientById.get(insurance.patient_id);
    const insurerName =
      (Array.isArray(insurance.insurers) ? insurance.insurers[0]?.name : insurance.insurers?.name) ?? "Plano de Saúde";

    let ageStr = "";
    if (patient?.birth_date) {
      const birth = new Date(patient.birth_date);
      const age = new Date().getFullYear() - birth.getFullYear();
      if (age >= 0 && age < 120) ageStr = ` (${age} anos)`;
    }

    const pct = auth.sessions_authorized > 0 ? Math.round((auth.sessions_used / auth.sessions_authorized) * 100) : 0;
    let itemStatus: "regular" | "attention" | "critical" = "regular";
    if (pct >= 90) {
      itemStatus = "critical";
    } else if (pct >= 70) {
      itemStatus = "attention";
    }

    items.push({
      id: auth.id,
      patientId: insurance.patient_id,
      patientName: (patient?.full_name ?? "—") + ageStr,
      insurerName,
      specialty: auth.procedure_code || "Atendimento",
      authorizedHours: auth.sessions_authorized,
      consumedHours: auth.sessions_used,
      expiresAt: auth.valid_to,
      status: itemStatus,
      protocolNumber: auth.guide_number || `AUT-${auth.id.slice(0, 8)}`,
      validFrom: auth.valid_from,
      renewal: renewal
        ? {
            id: renewal.id,
            requestedAt: renewal.requested_at,
            sessionsRequested: renewal.sessions_authorized,
            validFrom: renewal.valid_from,
            validTo: renewal.valid_to,
          }
        : null,
    });
  }

  return items.sort((a, b) => {
    const priority = { critical: 0, attention: 1, regular: 2 };
    return priority[a.status] - priority[b.status];
  });
}

export type ExpiredDocument = {
  patientId: string;
  patientName: string;
  categoryLabel: string;
  validUntil: string;
  daysExpired: number;
};

/** Documentos com validade vencida (§9.5), escopados por clínica via patients. */
async function getExpiredDocuments(supabase: Supa, clinicId: string): Promise<ExpiredDocument[]> {
  const today = civilDateInTimeZone(new Date(), CLINIC_TIMEZONE);

  const { data } = await supabase
    .from("documents")
    .select("category, valid_until, patients!inner(id, full_name, clinic_id)")
    .eq("patients.clinic_id", clinicId)
    .not("valid_until", "is", null)
    .lt("valid_until", today);

  return (data ?? []).map((d) => {
    const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
    const daysExpired = Math.floor(
      (new Date(`${today}T00:00:00`).getTime() - new Date(`${d.valid_until}T00:00:00`).getTime()) / 86_400_000,
    );
    return {
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      categoryLabel: d.category,
      validUntil: d.valid_until as string,
      daysExpired,
    };
  });
}

export type UnansweredInteressado = {
  patientId: string;
  patientName: string;
  minutesWaiting: number;
  createdAt: string;
};

/**
 * Interessados sem primeiro retorno humano há mais de 15 minutos (§9.1). Depende de
 * `patients.first_contact_at` só ser gravado quando alguém de fato retorna o
 * contato (ver `registerFirstContact` em app/recepcao/pacientes/actions.ts) —
 * nunca no momento do cadastro, senão esse alerta nunca dispara.
 */
async function getUnansweredInteressados(supabase: Supa, clinicId: string, minutesThreshold = 15): Promise<UnansweredInteressado[]> {
  const cutoff = new Date(Date.now() - minutesThreshold * 60_000).toISOString();

  const { data } = await supabase
    .from("patients")
    .select("id, full_name, created_at")
    .eq("clinic_id", clinicId)
    .eq("status", "interessado")
    .is("first_contact_at", null)
    .lte("created_at", cutoff)
    .order("created_at", { ascending: true });

  // Quem tem contato na esteira (registration_drafts) já é acompanhado lá —
  // pendente, autorizado, dispensado ou com agendamento liberado. Mesma regra
  // de getPendingPatients: listar de novo aqui duplicava a família na fila e
  // mantinha "sem retorno" um interessado que a Supervisão já liberou.
  const interessadoIds = (data ?? []).map((p) => p.id);
  const { data: pipelineDrafts } = interessadoIds.length
    ? await supabase.from("registration_drafts").select("patient_id").in("patient_id", interessadoIds).neq("status", "rejected")
    : { data: [] as { patient_id: string | null }[] };
  const pipelinePatientIds = new Set((pipelineDrafts ?? []).map((d) => d.patient_id).filter((id): id is string => Boolean(id)));

  return (data ?? []).filter((p) => !pipelinePatientIds.has(p.id)).map((p) => ({
    patientId: p.id,
    patientName: p.full_name,
    minutesWaiting: Math.floor((Date.now() - new Date(p.created_at).getTime()) / 60_000),
    createdAt: p.created_at,
  }));
}

/**
 * Pacientes cadastrados direto pela recepção ("Novo paciente") que esperam a guia do plano.
 * Sem rascunho de WhatsApp não há linha do tempo de autorização, então entram na Fila como item de
 * paciente. A regra de quem entra está em lib/direct-patient-queue-pure.ts.
 */
async function getDirectPatientsAwaitingPlan(supabase: Supa, clinicId: string): Promise<DirectPatientAwaitingPlan[]> {
  const { data } = await supabase
    .from("patients")
    .select(
      "id, full_name, created_at, evaluated_at, first_session_at, guardians(full_name, phone), patient_insurance(is_private, insurers(name))",
    )
    .eq("clinic_id", clinicId)
    .eq("status", "avaliacao")
    .is("evaluated_at", null)
    .is("first_session_at", null);

  const rows: DirectPatientRow[] = (data ?? []).map((p) => ({
    id: p.id,
    full_name: p.full_name,
    created_at: p.created_at,
    evaluated_at: p.evaluated_at,
    first_session_at: p.first_session_at,
    guardians: (p.guardians ?? []).map((g) => ({ full_name: g.full_name, phone: g.phone })),
    patient_insurance: (p.patient_insurance ?? []).map((i) => {
      const insurer = i.insurers as { name: string } | { name: string }[] | null;
      return { is_private: i.is_private, insurer_name: (Array.isArray(insurer) ? insurer[0]?.name : insurer?.name) ?? null };
    }),
  }));

  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];

  const [{ data: auths }, { data: appts }, { data: drafts }] = await Promise.all([
    supabase.from("authorizations").select("patient_insurance!inner(patient_id)").in("patient_insurance.patient_id", ids).eq("status", "ativa"),
    supabase
      .from("appointments")
      .select("patient_id")
      .in("patient_id", ids)
      .eq("is_evaluation", true)
      .not("status", "in", `(${CANCELLED_APPOINTMENT_STATUSES.join(",")})`),
    supabase.from("registration_drafts").select("patient_id").in("patient_id", ids).neq("status", "rejected"),
  ]);

  const withActiveAuthorization = new Set(
    (auths ?? []).flatMap((a) => {
      const pi = a.patient_insurance as { patient_id: string } | { patient_id: string }[] | null;
      if (!pi) return [];
      return Array.isArray(pi) ? pi.map((x) => x.patient_id) : [pi.patient_id];
    }),
  );
  const withEvaluationScheduled = new Set((appts ?? []).map((a) => a.patient_id));
  const withOpenDraft = new Set((drafts ?? []).map((d) => d.patient_id).filter((id): id is string => Boolean(id)));

  return pickDirectPatientsAwaitingPlan(rows, { withActiveAuthorization, withEvaluationScheduled, withOpenDraft });
}

export type AutoFaltaPendingReason = {
  appointmentId: string;
  patientId: string;
  patientName: string;
  startsAt: string;
  minutesAgo: number;
};

/**
 * Faltas marcadas pela rotina automática de baixa de presença
 * (auto_resolve_appointments, supabase/migrations/20260906000016_auto_
 * attendance_resolution.sql) que ainda não têm motivo — a rotina só sabe
 * dizer "não teve check-in", quem preenche o porquê é a recepção (ver
 * setAutoFaltaReason em app/recepcao/agenda/session-actions.ts).
 */
async function getAutoFaltasSemMotivo(supabase: Supa, clinicId: string): Promise<AutoFaltaPendingReason[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any)
    .from("appointments")
    .select("id, starts_at, patients!inner(id, full_name, clinic_id)")
    .eq("patients.clinic_id", clinicId)
    .eq("status", "falta_familia")
    .eq("auto_marked", true)
    .is("cancel_reason", null)
    .order("starts_at", { ascending: true });

  return ((data as any[]) ?? []).map((a: any) => {
    const patient = Array.isArray(a.patients) ? a.patients[0] : a.patients;
    return {
      appointmentId: a.id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      startsAt: a.starts_at,
      minutesAgo: Math.floor((Date.now() - new Date(a.starts_at).getTime()) / 60_000),
    };
  });
}

export type PendingRescheduleRequest = {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  message: string;
  createdAt: string;
};

/**
 * Pedidos de remarcação da família ainda não resolvidos (PRD §3.4,
 * reschedule_requests, 20260906000019) — escopados por clínica via
 * appointments→patients (mesmo padrão de getAutoFaltasSemMotivo acima).
 */
async function getPendingRescheduleRequests(supabase: Supa, clinicId: string): Promise<PendingRescheduleRequest[]> {
  const { data } = await supabase
    .from("reschedule_requests")
    .select("id, appointment_id, message, created_at, appointments!inner(patient_id, patients!inner(id, full_name, clinic_id))")
    .eq("status", "em_analise")
    .eq("appointments.patients.clinic_id", clinicId)
    .order("created_at", { ascending: true });

  return (data ?? []).map((r) => {
    const appt = Array.isArray(r.appointments) ? r.appointments[0] : r.appointments;
    const patient = appt ? (Array.isArray(appt.patients) ? appt.patients[0] : appt.patients) : null;
    return {
      id: r.id,
      appointmentId: r.appointment_id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      message: r.message,
      createdAt: r.created_at,
    };
  });
}

export type PendingFamilyDocument = {
  id: string;
  patientId: string;
  patientName: string;
  note: string | null;
  uploadedAt: string;
};

/**
 * Documentos enviados pela família (PRD §3.6, category='familia_envio',
 * 20260906000020) ainda não conferidos (reviewed_at is null). Conferência é da
 * Supervisão (aba Caixa de entrada) — não entra na fila de pendências da recepção.
 */
export async function getPendingFamilyDocuments(supabase: Supa, clinicId: string): Promise<PendingFamilyDocument[]> {
  const { data } = await supabase
    .from("documents")
    .select("id, note, uploaded_at, patients!inner(id, full_name, clinic_id)")
    .eq("category", "familia_envio")
    .eq("patients.clinic_id", clinicId)
    .is("reviewed_at", null)
    .order("uploaded_at", { ascending: true });

  return (data ?? []).map((d) => {
    const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
    return {
      id: d.id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      note: d.note,
      uploadedAt: d.uploaded_at,
    };
  });
}

/** Guia nova já pedida ao plano, aguardando a resposta (linha "pendente" de `authorizations`). */
export type RenewalPendingGuide = {
  authorizationId: string;
  requestedAt: string | null;
  sessionsRequested: number;
  validFrom: string;
  validTo: string;
};

export type AuthorizationRenewalRequest = {
  id: string;
  patientId: string;
  patientName: string;
  insurerName: string;
  status: "pendente" | "solicitada_convenio";
  createdAt: string;
  pendingGuide?: RenewalPendingGuide;
};

/**
 * Solicitações de renovação já abertas automaticamente (tabela
 * `authorization_renewal_requests`, ver supabase/migrations/20260906000017_
 * authorization_renewal_requests.sql) pela rotina diária
 * `refresh_authorization_renewal_requests` — a mesma condição de vencimento
 * ≤15 dias / ≤4 sessões restantes que `getExpiringAuthorizations` já mostra
 * como aviso, só que aqui a solicitação (e o aviso à família) já foi
 * disparada; falta só a recepção cadastrar a nova guia na AutorizacaoWizard
 * e marcar como resolvida (ver authorization-renewal-actions.ts nesta pasta).
 */
async function getAuthorizationRenewalRequests(supabase: Supa, clinicId: string): Promise<AuthorizationRenewalRequest[]> {
  const { data } = await supabase
    .from("authorization_renewal_requests")
    .select(
      "id, status, created_at, authorization_id, patient_insurance:patient_insurance_id(patient_id, insurers(name), patients(id, full_name, clinic_id))",
    )
    .in("status", ["pendente", "solicitada_convenio"])
    .order("created_at", { ascending: true });

  // Guia nova já pedida ao plano: linha "pendente" apontando para a guia atual.
  const previousIds = (data ?? []).map((r) => r.authorization_id).filter((id): id is string => Boolean(id));
  const pendingByPrevious = new Map<string, RenewalPendingGuide>();
  if (previousIds.length > 0) {
    const { data: pending } = await supabase
      .from("authorizations")
      .select("id, previous_authorization_id, requested_at, sessions_authorized, valid_from, valid_to")
      .eq("status", "pendente")
      .in("previous_authorization_id", previousIds);
    for (const a of pending ?? []) {
      if (!a.previous_authorization_id) continue;
      pendingByPrevious.set(a.previous_authorization_id, {
        authorizationId: a.id,
        requestedAt: a.requested_at,
        sessionsRequested: a.sessions_authorized,
        validFrom: a.valid_from,
        validTo: a.valid_to,
      });
    }
  }

  const result: AuthorizationRenewalRequest[] = [];
  for (const r of data ?? []) {
    const pi = Array.isArray(r.patient_insurance) ? r.patient_insurance[0] : r.patient_insurance;
    if (!pi) continue;
    const patient = Array.isArray(pi.patients) ? pi.patients[0] : pi.patients;
    if (!patient || patient.clinic_id !== clinicId) continue;
    const insurerName = (Array.isArray(pi.insurers) ? pi.insurers[0]?.name : pi.insurers?.name) ?? "Plano de Saúde";

    result.push({
      id: r.id,
      patientId: patient.id,
      patientName: patient.full_name,
      insurerName,
      status: r.status as "pendente" | "solicitada_convenio",
      createdAt: r.created_at,
      pendingGuide: r.authorization_id ? pendingByPrevious.get(r.authorization_id) : undefined,
    });
  }
  return result;
}

export type PendingDraftFile = {
  id: string;
  name: string;
  mimeType: string;
  /** Tipo de documento que a IA reconheceu (carteirinha, laudo…), quando reconheceu. */
  detectedType: string | null;
};

/** Par rótulo/valor já pronto pra exibição — a fila não devolve o JSON cru da extração. */
export type PendingDraftFact = { label: string; value: string };

export type PendingDraftMessage = {
  direction: "inbound" | "outbound";
  body: string;
  sentAt: string;
  hasMedia: boolean;
};

/** Guia que o plano autorizou, como a recepção registrou na etapa 3 da linha do tempo. */
export type DraftAuthorizedGuide = {
  guide_number: string | null;
  procedure_code: string | null;
  sessions_authorized: number | null;
  valid_from: string | null;
  valid_to: string | null;
  authorization_password: string | null;
  password_valid_until: string | null;
  /** Procedimentos autorizados (código, descrição, quantidade) — uma linha por terapia da guia. */
  procedures: { code: string; description: string; quantity: number }[];
};

/**
 * Linha do tempo de um contato: documentos recebidos → guia enviada ao plano →
 * plano autorizou → habilitado para agendamento. A etapa 1 é sempre "feita" (o
 * contato só existe porque mandou arquivos); as três seguintes são checadas à
 * mão pela recepção/supervisão. `schedulingEnabledAt` é o "ok" que a Agenda 1ª
 * Avaliação da Supervisão exige antes de deixar marcar.
 */
export type DraftPipeline = {
  /** "enviada" = a clínica já mandou a guia ao plano, ainda sem resposta. */
  authorization: "pendente" | "enviada" | "autorizada" | "dispensada";
  guideSentAt: string | null;
  guideSentByName: string | null;
  authorizedAt: string | null;
  authorizedByName: string | null;
  authorizedGuide: DraftAuthorizedGuide | null;
  /** Guia já gravada em `authorizations` (só possível quando o paciente e o plano já existem). */
  authorizationId: string | null;
  schedulingEnabledAt: string | null;
  /** Devolvido pela Supervisão (texto interno — a família nunca vê). Limpo ao habilitar de novo. */
  returned: { at: string; reason: string; byName: string | null } | null;
  /**
   * "Plano negou" / "Plano pediu mais documentos" como gravados (20261110120000), sem checar se
   * já foram resolvidos. Quem decide se ainda valem é activePlanOutcome (lib/fila/fila-model-pure.ts):
   * reenviar a guia depois da marca, ou o plano autorizar, resolve.
   */
  planDeniedAt: string | null;
  planAskedMoreDocsAt: string | null;
  /**
   * Guia que a IA leu nos arquivos enviados (extracted.authorization) —
   * só sugestão para pré-preencher o formulário da etapa 3, a recepção confere.
   */
  suggestedGuide: DraftAuthorizedGuide | null;
  /** Cadastro conferido — existe paciente no sistema e a Supervisão consegue achá-lo na agenda. */
  registered: boolean;
};

export type PendingRegistrationDraft = {
  id: string;
  patientId: string | null;
  patientName: string | null;
  /** `patients.status` do paciente vinculado; "interessado" ainda não tem prontuário. */
  patientStatus: string | null;
  sourcePhone: string | null;
  source: "whatsapp" | "portal";
  status: "pending" | "processing" | "extracted" | "failed" | "validated";
  pipeline: DraftPipeline;
  createdAt: string;
  /** Texto que veio junto com os arquivos (legenda da mídia no WhatsApp / observação do portal). */
  guardianMessage: string | null;
  files: PendingDraftFile[];
  facts: PendingDraftFact[];
  warnings: string[];
  error: string | null;
  /** Últimas mensagens da conversa de WhatsApp do mesmo telefone. */
  messages: PendingDraftMessage[];
  /**
   * Cobranças de documento pendente já disparadas para este telefone
   * (messages.template_key = documento_pendente:<key>) — o cartão usa isso
   * para mostrar "já cobrado em …" e evitar a família receber a mesma
   * cobrança de novo a cada troca de plantão.
   */
  documentRequests: PendingDraftDocumentRequest[];
  /** O que já veio e o que falta (dados + documentos), calculado em lib/lead-pendencies.ts. */
  pendencies: LeadPendencies;
  /** Quantidade de rascunhos mesclados quando o mesmo responsável mandou dados em várias conversas. */
  mergedDraftsCount?: number;
  /** Rascunhos mesclados neste caso (principal primeiro). Ausente quando não houve mescla: só o próprio. */
  mergedDraftIds?: string[];
};

export type PendingDraftDocumentRequest = {
  key: MissingDocumentKey;
  sentAt: string;
};

const DRAFT_FACT_LABELS: { section: string; field: string; label: string }[] = [
  { section: "patient", field: "full_name", label: "Criança" },
  { section: "patient", field: "birth_date", label: "Nascimento" },
  { section: "patient", field: "cpf", label: "CPF da criança" },
  { section: "patient", field: "cid", label: "CID" },
  { section: "patient", field: "complaint_hint", label: "Queixa" },
  { section: "guardian", field: "full_name", label: "Responsável" },
  { section: "guardian", field: "relationship", label: "Vínculo" },
  { section: "guardian", field: "phone", label: "Telefone" },
  { section: "guardian", field: "email", label: "E-mail" },
  { section: "guardian", field: "cpf", label: "CPF do responsável" },
  { section: "insurance", field: "insurer_name", label: "Plano de saúde" },
  { section: "insurance", field: "card_number", label: "Carteirinha" },
  { section: "insurance", field: "plan_name", label: "Plano" },
  { section: "authorization", field: "guide_number", label: "Guia" },
  { section: "authorization", field: "sessions_authorized", label: "Sessões autorizadas" },
  { section: "authorization", field: "valid_to", label: "Guia válida até" },
];

/**
 * Achata o JSON da extração nos pares que a recepção precisa ler de relance,
 * pulando o que veio vazio. Só leitura — a edição continua na tela de
 * validação do rascunho.
 */
function draftFacts(extracted: unknown, bot?: unknown): PendingDraftFact[] {
  const facts: PendingDraftFact[] = [];
  const root = extracted && typeof extracted === "object" ? (extracted as Record<string, unknown>) : {};
  for (const { section, field, label } of DRAFT_FACT_LABELS) {
    const block = root[section];
    if (!block || typeof block !== "object") continue;
    const raw = (block as Record<string, unknown>)[field];
    if (raw === null || raw === undefined || raw === "") continue;
    facts.push({ label, value: String(raw) });
  }
  const therapies = desiredTherapiesFromBot(bot);
  if (therapies) facts.push({ label: "Terapias desejadas", value: therapies });
  return facts;
}

/**
 * Resumo de uma linha do item na fila. Sempre começa pelo que já está em mãos
 * (arquivos e dados), nunca por "aguardando IA": o estado da extração é um
 * detalhe no fim, porque o trabalho da recepção não depende dela.
 *
 * Sem o telefone (vai no título quando não há nome) e sem o "Faltam N: ..."
 * (o chip e as pílulas da linha já dizem o que falta — repetir aqui era ruído).
 */
function draftDetail(d: PendingRegistrationDraft): string {
  const parts: string[] = [];
  if (d.mergedDraftsCount && d.mergedDraftsCount > 1) {
    parts.push(`unificado de ${d.mergedDraftsCount} conversas`);
  }
  parts.push(d.source === "whatsapp" ? "WhatsApp" : "Portal da família");
  parts.push(d.files.length === 1 ? "1 arquivo" : `${d.files.length} arquivos`);
  if (d.facts.length > 0) parts.push(d.facts.length === 1 ? "1 dado já lido" : `${d.facts.length} dados já lidos`);
  if (d.status === "validated") parts.push("cadastro conferido");
  else if (d.status === "failed") parts.push("leitura automática falhou — conferir manualmente");
  else if (d.status === "pending" || d.status === "processing") parts.push("leitura automática em andamento");
  return parts.join(" · ");
}

/** Quantas mensagens da conversa acompanham cada rascunho na fila. */
const DRAFT_TRANSCRIPT_LIMIT = 12;

/**
 * Últimas mensagens trocadas com cada telefone que mandou rascunho, pra fila
 * de pendências mostrar o contexto da conversa sem obrigar a recepção a abrir
 * o módulo de Atendimento. Uma consulta por tabela (conversas, mensagens) —
 * não uma por rascunho.
 */
async function getDraftConversationMessages(
  supabase: Supa,
  phones: string[],
): Promise<Map<string, PendingDraftMessage[]>> {
  const byPhone = new Map<string, PendingDraftMessage[]>();
  if (phones.length === 0) return byPhone;

  const { data: conversations } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .in("phone_number", phones);
  if (!conversations || conversations.length === 0) return byPhone;

  const phoneByConversation = new Map(conversations.map((c) => [c.id, c.phone_number]));

  const { data: messages } = await supabase
    .from("messages")
    .select("conversation_id, direction, body, media_url, sent_at")
    .in("conversation_id", [...phoneByConversation.keys()])
    .order("sent_at", { ascending: false })
    .limit(DRAFT_TRANSCRIPT_LIMIT * phoneByConversation.size);

  for (const m of messages ?? []) {
    // sent_at é nullable no schema; sem data a mensagem não tem como ser
    // situada na conversa, então fica de fora.
    if (!m.conversation_id || !m.sent_at) continue;
    const phone = phoneByConversation.get(m.conversation_id);
    if (!phone) continue;
    const list = byPhone.get(phone) ?? [];
    byPhone.set(phone, list);
    // Vem em ordem decrescente: empilha até o teto e inverte no fim.
    if (list.length >= DRAFT_TRANSCRIPT_LIMIT) continue;
    list.push({
      direction: m.direction === "inbound" ? "inbound" : "outbound",
      body: m.body ?? "",
      sentAt: m.sent_at,
      hasMedia: Boolean(m.media_url),
    });
  }

  for (const list of byPhone.values()) list.reverse();
  return byPhone;
}

/**
 * Cobranças de documento pendente já enviadas para cada telefone
 * (app/recepcao/pacientes/pendencias/document-request-actions.ts grava
 * `messages.template_key = documento_pendente:<key>`). Consulta separada da
 * do histórico de conversa de propósito: o transcrito é cortado nas últimas
 * DRAFT_TRANSCRIPT_LIMIT mensagens, e uma cobrança de três dias atrás — que é
 * exatamente a que interessa saber antes de cobrar de novo — já teria caído
 * fora dele.
 */
async function getDraftDocumentRequests(
  supabase: Supa,
  phones: string[],
): Promise<Map<string, PendingDraftDocumentRequest[]>> {
  const byPhone = new Map<string, PendingDraftDocumentRequest[]>();
  if (phones.length === 0) return byPhone;

  const { data: conversations } = await supabase
    .from("twilio_conversations")
    .select("id, phone_number")
    .in("phone_number", phones);
  if (!conversations || conversations.length === 0) return byPhone;

  const phoneByConversation = new Map(conversations.map((c) => [c.id, c.phone_number]));

  const { data: messages } = await supabase
    .from("messages")
    .select("conversation_id, template_key, sent_at")
    .in("conversation_id", [...phoneByConversation.keys()])
    .like("template_key", `${TEMPLATE_KEY_PREFIX}%`)
    .order("sent_at", { ascending: false });

  for (const m of messages ?? []) {
    if (!m.conversation_id || !m.sent_at) continue;
    const phone = phoneByConversation.get(m.conversation_id);
    if (!phone) continue;
    const key = parseTemplateKey(m.template_key);
    if (!key) continue;
    const list = byPhone.get(phone) ?? [];
    byPhone.set(phone, list);
    // Vem em ordem decrescente: a primeira de cada tipo é a mais recente.
    if (list.some((r) => r.key === key)) continue;
    list.push({ key, sentAt: m.sent_at });
  }

  return byPhone;
}

function parseAuthorizedGuide(raw: unknown): DraftAuthorizedGuide | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const sessions = Number(g.sessions_authorized);
  return {
    guide_number: text(g.guide_number),
    procedure_code: text(g.procedure_code),
    sessions_authorized: Number.isFinite(sessions) && sessions > 0 ? sessions : null,
    valid_from: text(g.valid_from),
    valid_to: text(g.valid_to),
    authorization_password: text(g.authorization_password),
    password_valid_until: text(g.password_valid_until),
    procedures: parseGuideProcedures(g.procedures),
  };
}

export function parseGuideProcedures(raw: unknown): DraftAuthorizedGuide["procedures"] {
  if (!Array.isArray(raw)) return [];
  const out: DraftAuthorizedGuide["procedures"] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const quantity = Number(p.quantity);
    if (typeof p.code !== "string" || !p.code.trim() || !Number.isFinite(quantity) || quantity <= 0) continue;
    out.push({ code: p.code.trim(), description: typeof p.description === "string" ? p.description.trim() : "", quantity });
  }
  return out;
}

function suggestedGuideFromExtraction(extracted: unknown): DraftAuthorizedGuide | null {
  if (!extracted || typeof extracted !== "object") return null;
  const guide = parseAuthorizedGuide((extracted as Record<string, unknown>).authorization);
  if (!guide) return null;
  return Object.values(guide).some((v) => v !== null) ? guide : null;
}

type DraftPendencySources = {
  botByDraft: Map<string, unknown>;
  docCategoriesByPatient: Map<string, string[]>;
  insuredPatients: Set<string>;
  insuredPhones: Set<string>;
};

/**
 * Insumos do cálculo de pendências (lib/lead-pendencies.ts) que não vêm na
 * consulta principal: o que o responsável digitou no bot (`bot_collected`,
 * migration 20260921060000 — fora de database.types.ts, daí a leitura solta),
 * as categorias dos documentos do paciente-lead (a mídia mandada depois de uma
 * cobrança entra em `documents`, não no rascunho) e se já há convênio
 * identificado (vínculo do paciente ou plano detectado na conversa). Uma
 * consulta por tabela para todos os rascunhos — nunca uma por rascunho.
 */
async function getDraftPendencySources(
  supabase: Supa,
  draftIds: string[],
  patientIds: string[],
  phones: string[],
): Promise<DraftPendencySources> {
  const sources: DraftPendencySources = {
    botByDraft: new Map(),
    docCategoriesByPatient: new Map(),
    insuredPatients: new Set(),
    insuredPhones: new Set(),
  };

  const [bot, docs, insurance, conversations] = await Promise.all([
    draftIds.length > 0
      ? (supabase as unknown as SupabaseClient).from("registration_drafts").select("id, bot_collected").in("id", draftIds)
      : null,
    patientIds.length > 0 ? supabase.from("documents").select("patient_id, category").in("patient_id", patientIds) : null,
    patientIds.length > 0
      ? supabase.from("patient_insurance").select("patient_id, insurer_id, is_private").in("patient_id", patientIds)
      : null,
    phones.length > 0
      ? supabase.from("twilio_conversations").select("phone_number, insurer_id").in("phone_number", phones).not("insurer_id", "is", null)
      : null,
  ]);

  for (const row of (bot?.data ?? []) as { id: string; bot_collected: unknown }[]) {
    sources.botByDraft.set(row.id, row.bot_collected);
  }
  for (const row of docs?.data ?? []) {
    if (!row.patient_id || !row.category) continue;
    const list = sources.docCategoriesByPatient.get(row.patient_id) ?? [];
    list.push(row.category);
    sources.docCategoriesByPatient.set(row.patient_id, list);
  }
  for (const row of insurance?.data ?? []) {
    if (row.insurer_id && !row.is_private) sources.insuredPatients.add(row.patient_id);
  }
  for (const row of conversations?.data ?? []) {
    if (row.phone_number) sources.insuredPhones.add(row.phone_number);
  }
  return sources;
}

/**
 * Rascunhos do "cadastro assistido por IA" (registration_drafts,
 * 20260907000001) que ainda têm trabalho da recepção: os não validados nem
 * rejeitados — inclusive os que a IA ainda não leu (pending/processing) e os
 * que ela não conseguiu ler (failed) — e os já validados que ainda não foram
 * habilitados para agendamento (etapa 3 da linha do tempo, 20260921050000).
 * O contato só sai da fila quando o cadastro está conferido E a Supervisão
 * já pode agendar.
 * A extração automática é só um acelerador: o que a família mandou (arquivos,
 * legenda e a conversa do WhatsApp) já basta pra recepção trabalhar o
 * contato, então o item entra na fila desde o primeiro arquivo, sem esperar
 * a IA.
 */
function returnedInfo(d: {
  returned_to_reception_at: string | null;
  returned_to_reception_reason: string | null;
  returned_by: { full_name: string | null } | { full_name: string | null }[] | null;
}): { at: string; reason: string; byName: string | null } | null {
  if (!d.returned_to_reception_at) return null;
  const by = Array.isArray(d.returned_by) ? d.returned_by[0] : d.returned_by;
  return { at: d.returned_to_reception_at, reason: d.returned_to_reception_reason ?? "", byName: by?.full_name ?? null };
}

/** Aplica draftReadFilters (lib/intake-detail-pick-pure.ts) a uma leitura de registration_drafts. */
function applyDraftReadFilters<Q extends DraftReadQuery<Q>>(query: Q, onlyIds?: string[]): Q {
  const f = draftReadFilters(onlyIds);
  let q = query;
  if (f.activeOnly) {
    // Leads ativos da recepção: em triagem/autorização, prontos para agendar ou devolvidos pela Supervisão
    q = q.neq("status", "rejected").or("status.in.(pending,processing,extracted),returned_to_reception_at.not.is.null");
  }
  if (f.ids) q = q.in("id", f.ids);
  return q;
}

type DraftReadQuery<Q> = {
  neq(column: "status", value: string): Q;
  or(filters: string): Q;
  in(column: "id", values: string[]): Q;
};

/**
 * Leads ativos da recepção, já consolidados entre conversas do mesmo caso.
 * - `onlyIds`: lê só esses rascunhos, inclusive os já rejeitados por mescla (o detalhe da Fila passa os
 *   mesclados no caso; não relê a fila inteira).
 * - `persistMerge: false`: consolida só em memória, sem gravar a mesclagem (leituras como o GET do detalhe).
 */
async function getPendingRegistrationDrafts(
  supabase: Supa,
  clinicId: string,
  opts: { onlyIds?: string[]; persistMerge?: boolean } = {},
): Promise<PendingRegistrationDraft[]> {
  const onlyIds = opts.onlyIds;
  if (onlyIds && onlyIds.length === 0) return [];
  const fullQuery = supabase
      .from("registration_drafts")
      .select(
        "id, patient_id, source, source_phone, status, created_at, guardian_message, extracted, warnings, error, guide_sent_at, sent_by:profiles!guide_sent_by(full_name), plan_authorized_at, authorized_by:profiles!plan_authorized_by(full_name), authorization_waived, authorized_guide, authorization_id, scheduling_enabled_at, returned_to_reception_at, returned_to_reception_reason, returned_by:profiles!returned_to_reception_by(full_name), plan_denied_at, plan_more_docs_at, patients(full_name, status), registration_draft_files(id, original_name, mime_type, detected_type, created_at)",
      )
      .eq("clinic_id", clinicId);
  const full = await applyDraftReadFilters(fullQuery, onlyIds).order("created_at", { ascending: true });
  let data = full.data;
  if (full.error) {
    if (isMissingIntakeColumnError(full.error)) {
      // Migration das colunas plan_denied/plan_more_docs ainda não aplicada: lê sem elas.
      const legacyQuery = supabase
      .from("registration_drafts")
      .select(
        "id, patient_id, source, source_phone, status, created_at, guardian_message, extracted, warnings, error, guide_sent_at, sent_by:profiles!guide_sent_by(full_name), plan_authorized_at, authorized_by:profiles!plan_authorized_by(full_name), authorization_waived, authorized_guide, authorization_id, scheduling_enabled_at, returned_to_reception_at, returned_to_reception_reason, returned_by:profiles!returned_to_reception_by(full_name), patients(full_name, status), registration_draft_files(id, original_name, mime_type, detected_type, created_at)",
      )
      .eq("clinic_id", clinicId);
      const legacy = await applyDraftReadFilters(legacyQuery, onlyIds).order("created_at", { ascending: true });
      if (legacy.error) {
        console.error("getPendingRegistrationDrafts: erro ao ler registration_drafts", legacy.error.code, legacy.error.message);
      }
      data = (legacy.data ?? []).map((r) => ({ ...r, plan_denied_at: null, plan_more_docs_at: null }));
    } else {
      console.error("getPendingRegistrationDrafts: erro ao ler registration_drafts", full.error.code, full.error.message);
    }
  }

  const allRows = data ?? [];
  const phones = [...new Set(allRows.map((d) => d.source_phone).filter((p): p is string => Boolean(p)))];
  const patientIds = [...new Set(allRows.map((d) => d.patient_id).filter((p): p is string => Boolean(p)))];
  const [messagesByPhone, requestsByPhone, pendencySources] = await Promise.all([
    getDraftConversationMessages(supabase, phones),
    getDraftDocumentRequests(supabase, phones),
    getDraftPendencySources(
      supabase,
      allRows.map((d) => d.id),
      patientIds,
      phones,
    ),
  ]);

  // Candidatura a emprego (currículo/vaga) não é lead de paciente: não entra na fila.
  const rows = allRows.filter((d) => {
    const ext = d.extracted && typeof d.extracted === "object" ? (d.extracted as Record<string, unknown>) : null;
    const pat = ext?.patient && typeof ext.patient === "object" ? (ext.patient as Record<string, unknown>) : null;
    const inbound = (d.source_phone ? messagesByPhone.get(d.source_phone) : undefined)?.filter((m) => m.direction === "inbound") ?? [];
    return !isJobInquiryLead({
      texts: [typeof pat?.complaint_hint === "string" ? pat.complaint_hint : null, d.guardian_message, ...inbound.map((m) => m.body)],
      fileTypes: (d.registration_draft_files ?? []).map((f: { detected_type: string | null }) => f.detected_type),
      hasBotData: isBotDatumPresent(pendencySources.botByDraft.get(d.id)),
    });
  });

  const drafts: PendingRegistrationDraft[] = rows.map((d) => {
    const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
    const sentBy = Array.isArray(d.sent_by) ? d.sent_by[0] : d.sent_by;
    const authorizedBy = Array.isArray(d.authorized_by) ? d.authorized_by[0] : d.authorized_by;
    const files = (d.registration_draft_files ?? []) as {
      id: string;
      original_name: string | null;
      mime_type: string;
      detected_type: string | null;
      created_at: string;
    }[];
    const pendencies = computeLeadPendencies({
      extracted: d.extracted,
      bot: pendencySources.botByDraft.get(d.id) ?? null,
      fileTypes: files.map((f) => f.detected_type),
      patientDocCategories: d.patient_id ? (pendencySources.docCategoriesByPatient.get(d.patient_id) ?? []) : [],
      insurerKnown:
        (d.patient_id ? pendencySources.insuredPatients.has(d.patient_id) : false) ||
        (d.source_phone ? pendencySources.insuredPhones.has(d.source_phone) : false),
      authorizationWaived: d.authorization_waived,
      planAuthorizedAt: d.plan_authorized_at,
      hasAuthorizedGuide: Boolean(d.authorized_guide) || Boolean(d.authorization_id),
      draftStatus: d.status,
      filesCount: files.length,
    });
    const ext = d.extracted && typeof d.extracted === "object" ? (d.extracted as Record<string, unknown>) : null;
    const extPat = ext?.patient && typeof ext.patient === "object" ? (ext.patient as Record<string, unknown>) : null;
    const botData = pendencySources.botByDraft.get(d.id);
    const botRec = botData && typeof botData === "object" ? (botData as Record<string, unknown>) : null;
    const resolvedPatientName =
      patient?.full_name ??
      (typeof extPat?.full_name === "string" && extPat.full_name.trim() ? extPat.full_name.trim() : null) ??
      (typeof botRec?.child_name === "string" && botRec.child_name.trim() ? botRec.child_name.trim() : null) ??
      null;

    return {
      id: d.id,
      patientId: d.patient_id,
      patientName: resolvedPatientName,
    patientStatus: patient?.status ?? null,
      sourcePhone: d.source_phone,
      source: d.source as "whatsapp" | "portal",
      status: d.status as PendingRegistrationDraft["status"],
      pipeline: {
        authorization: d.plan_authorized_at
          ? "autorizada"
          : d.authorization_waived
            ? "dispensada"
            : d.guide_sent_at
              ? "enviada"
              : "pendente",
        guideSentAt: d.guide_sent_at,
        guideSentByName: sentBy?.full_name ?? null,
        authorizedAt: d.plan_authorized_at,
        authorizedByName: authorizedBy?.full_name ?? null,
        authorizedGuide: parseAuthorizedGuide(d.authorized_guide),
        authorizationId: d.authorization_id,
        schedulingEnabledAt: d.scheduling_enabled_at,
        returned: returnedInfo(d),
        planDeniedAt: d.plan_denied_at,
        planAskedMoreDocsAt: d.plan_more_docs_at,
        suggestedGuide: suggestedGuideFromExtraction(d.extracted),
        registered: d.status === "validated" && Boolean(d.patient_id),
      },
      createdAt: d.created_at,
      guardianMessage: d.guardian_message,
      files: [...files]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((f) => ({
          id: f.id,
          name: f.original_name ?? "arquivo",
          mimeType: f.mime_type,
          detectedType: f.detected_type,
        })),
      facts: draftFacts(d.extracted, pendencySources.botByDraft.get(d.id)),
      warnings: d.warnings ?? [],
      error: d.error,
      messages: (d.source_phone ? messagesByPhone.get(d.source_phone) : undefined) ?? [],
      documentRequests: (d.source_phone ? requestsByPhone.get(d.source_phone) : undefined) ?? [],
      pendencies,
    };
  });

  const rawExtractedByDraft = new Map<string, unknown>(rows.map((d) => [d.id, d.extracted]));
  const consolidated = consolidateRegistrationDrafts(drafts, pendencySources, rawExtractedByDraft, {
    persist: opts.persistMerge !== false,
  });

  // Partição estável: quem não tem mais nada faltando (pronto para conferir e
  // avançar na linha do tempo) sobe; dentro de cada grupo segue o mais antigo primeiro.
  return [
    ...consolidated.filter((d) => d.pendencies.missingCount === 0),
    ...consolidated.filter((d) => d.pendencies.missingCount > 0),
  ];
}

/**
 * O MESMO rascunho consolidado que a Fila de entrada mostra na lista: passa pela mesma consolidação de
 * getPendingRegistrationDrafts (arquivos, dados, pipeline, pendências e etapa mesclados entre conversas do
 * mesmo caso) e escolhe o item pelo id. Lista e detalhe não podem divergir, porque os botões do detalhe
 * saem do mesmo modelo de etapas. Se o caso já saiu da fila, cai no rascunho avulso.
 *
 * `memberIds` são os rascunhos que a lista mesclou neste caso (FilaItem.memberDraftIds): consolida só eles,
 * o que dá o mesmo grupo da lista sem reler a fila inteira. Leitura pura: nunca grava a mesclagem.
 */
export async function getConsolidatedRegistrationDraft(
  supabase: Supa,
  draftId: string,
  memberIds: string[],
  clinicId: string = DEV_CLINIC_ID,
): Promise<PendingRegistrationDraft | null> {
  const consolidated = await getPendingRegistrationDrafts(supabase, clinicId, { onlyIds: memberIds, persistMerge: false });
  return pickConsolidatedDraft(consolidated, draftId) ?? (await getSingleRegistrationDraft(supabase, draftId, clinicId));
}

/**
 * Busca e mapeia um ÚNICO rascunho de cadastramento por ID para carregamento instantâneo.
 */
export async function getSingleRegistrationDraft(
  supabase: Supa,
  draftId: string,
  clinicId: string = DEV_CLINIC_ID,
): Promise<PendingRegistrationDraft | null> {
  const fullRes = await supabase
    .from("registration_drafts")
    .select(
      "id, patient_id, source, source_phone, status, created_at, guardian_message, extracted, warnings, error, guide_sent_at, sent_by:profiles!guide_sent_by(full_name), plan_authorized_at, authorized_by:profiles!plan_authorized_by(full_name), authorization_waived, authorized_guide, authorization_id, scheduling_enabled_at, returned_to_reception_at, returned_to_reception_reason, returned_by:profiles!returned_to_reception_by(full_name), plan_denied_at, plan_more_docs_at, patients(full_name, status), registration_draft_files(id, original_name, mime_type, detected_type, created_at)",
    )
    .eq("id", draftId)
    .maybeSingle();
  let d = fullRes.data;
  if (fullRes.error) {
    if (isMissingIntakeColumnError(fullRes.error)) {
      // Migration das colunas plan_denied/plan_more_docs ainda não aplicada: lê sem elas.
      const legacy = await supabase
    .from("registration_drafts")
    .select(
      "id, patient_id, source, source_phone, status, created_at, guardian_message, extracted, warnings, error, guide_sent_at, sent_by:profiles!guide_sent_by(full_name), plan_authorized_at, authorized_by:profiles!plan_authorized_by(full_name), authorization_waived, authorized_guide, authorization_id, scheduling_enabled_at, returned_to_reception_at, returned_to_reception_reason, returned_by:profiles!returned_to_reception_by(full_name), patients(full_name, status), registration_draft_files(id, original_name, mime_type, detected_type, created_at)",
    )
    .eq("id", draftId)
    .maybeSingle();
      if (legacy.error) {
        console.error("getSingleRegistrationDraft: erro ao ler registration_drafts", legacy.error.code, legacy.error.message);
      }
      d = legacy.data ? { ...legacy.data, plan_denied_at: null, plan_more_docs_at: null } : null;
    } else {
      console.error("getSingleRegistrationDraft: erro ao ler registration_drafts", fullRes.error.code, fullRes.error.message);
    }
  }

  if (!d) return null;

  const phone = d.source_phone;
  const patientId = d.patient_id;
  const phones = phone ? [phone] : [];
  const patientIds = patientId ? [patientId] : [];

  const [messagesByPhone, requestsByPhone, pendencySources] = await Promise.all([
    getDraftConversationMessages(supabase, phones),
    getDraftDocumentRequests(supabase, phones),
    getDraftPendencySources(supabase, [d.id], patientIds, phones),
  ]);

  const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
  const sentBy = Array.isArray(d.sent_by) ? d.sent_by[0] : d.sent_by;
  const authorizedBy = Array.isArray(d.authorized_by) ? d.authorized_by[0] : d.authorized_by;
  const files = (d.registration_draft_files ?? []) as {
    id: string;
    original_name: string | null;
    mime_type: string;
    detected_type: string | null;
    created_at: string;
  }[];

  const pendencies = computeLeadPendencies({
    extracted: d.extracted,
    bot: pendencySources.botByDraft.get(d.id) ?? null,
    fileTypes: files.map((f) => f.detected_type),
    patientDocCategories: d.patient_id ? (pendencySources.docCategoriesByPatient.get(d.patient_id) ?? []) : [],
    insurerKnown:
      (d.patient_id ? pendencySources.insuredPatients.has(d.patient_id) : false) ||
      (d.source_phone ? pendencySources.insuredPhones.has(d.source_phone) : false),
    authorizationWaived: d.authorization_waived,
    planAuthorizedAt: d.plan_authorized_at,
    hasAuthorizedGuide: Boolean(d.authorized_guide) || Boolean(d.authorization_id),
    draftStatus: d.status,
    filesCount: files.length,
  });

  const ext = d.extracted && typeof d.extracted === "object" ? (d.extracted as Record<string, unknown>) : null;
  const extPat = ext?.patient && typeof ext.patient === "object" ? (ext.patient as Record<string, unknown>) : null;
  const botData = pendencySources.botByDraft.get(d.id);
  const botRec = botData && typeof botData === "object" ? (botData as Record<string, unknown>) : null;
  const resolvedPatientName =
    patient?.full_name ??
    (typeof extPat?.full_name === "string" && extPat.full_name.trim() ? extPat.full_name.trim() : null) ??
    (typeof botRec?.child_name === "string" && botRec.child_name.trim() ? botRec.child_name.trim() : null) ??
    null;

  const base: PendingRegistrationDraft = {
    id: d.id,
    patientId: d.patient_id,
    patientName: resolvedPatientName,
    patientStatus: patient?.status ?? null,
    sourcePhone: d.source_phone,
    source: d.source as "whatsapp" | "portal",
    status: d.status as PendingRegistrationDraft["status"],
    pipeline: {
      authorization: d.plan_authorized_at
        ? "autorizada"
        : d.authorization_waived
          ? "dispensada"
          : d.guide_sent_at
            ? "enviada"
            : "pendente",
      guideSentAt: d.guide_sent_at,
      guideSentByName: sentBy?.full_name ?? null,
      authorizedAt: d.plan_authorized_at,
      authorizedByName: authorizedBy?.full_name ?? null,
      authorizedGuide: parseAuthorizedGuide(d.authorized_guide),
      authorizationId: d.authorization_id,
      schedulingEnabledAt: d.scheduling_enabled_at,
      returned: returnedInfo(d),
      planDeniedAt: d.plan_denied_at,
      planAskedMoreDocsAt: d.plan_more_docs_at,
      suggestedGuide: suggestedGuideFromExtraction(d.extracted),
      registered: d.status === "validated" && Boolean(d.patient_id),
    },
    createdAt: d.created_at,
    guardianMessage: d.guardian_message,
    files: [...files]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((f) => ({
        id: f.id,
        name: f.original_name ?? "arquivo",
        mimeType: f.mime_type,
        detectedType: f.detected_type,
      })),
    facts: draftFacts(d.extracted, pendencySources.botByDraft.get(d.id)),
    warnings: d.warnings ?? [],
    error: d.error,
    messages: (d.source_phone ? messagesByPhone.get(d.source_phone) : undefined) ?? [],
    documentRequests: (d.source_phone ? requestsByPhone.get(d.source_phone) : undefined) ?? [],
    pendencies,
  };
  return base;
}

export type UnconfirmedCheckin = {
  id: string;
  patientId: string | null;
  patientName: string;
  ticketLabel: string;
  createdAt: string;
  minutesWaiting: number;
};

/**
 * Chegadas declaradas pelo QR da entrada (checkin_requests, 20260908040000)
 * ainda não confirmadas pela recepção, com mais de MIN_MINUTES_WAITING de
 * espera — abaixo disso a recepção ainda tem tempo de reagir ao som/badge do
 * painel de chegadas sem precisar entrar na fila unificada de pendências.
 * Escopada por `clinic_id` diretamente (e não via patients, como as demais
 * categorias): a linha de "visitante sem agendamento" não tem patient_id.
 */
async function getUnconfirmedCheckins(supabase: Supa, clinicId: string, minMinutesWaiting = 10): Promise<UnconfirmedCheckin[]> {
  const cutoff = new Date(Date.now() - minMinutesWaiting * 60_000).toISOString();

  const { data } = await supabase
    .from("checkin_requests")
    .select("id, ticket_label, created_at, patient_id, declared_first_name, patients(full_name)")
    .eq("clinic_id", clinicId)
    .eq("status", "aguardando")
    .lte("created_at", cutoff)
    .order("created_at", { ascending: true });

  return (data ?? []).map((r) => {
    const patient = Array.isArray(r.patients) ? r.patients[0] : r.patients;
    return {
      id: r.id,
      patientId: r.patient_id,
      patientName: patient?.full_name ?? r.declared_first_name,
      ticketLabel: r.ticket_label,
      createdAt: r.created_at,
      minutesWaiting: Math.floor((Date.now() - new Date(r.created_at).getTime()) / 60_000),
    };
  });
}

/**
 * Dá dono + prazo a cada item da fila (pending_queue_assignments, §9.1):
 * qualquer item sem assignment ganha um agora (assigned_to = plantonista
 * padrão, due_at = agora + DUE_MINUTES_BY_CATEGORY[categoria]); itens que já
 * têm assignment só carregam o que já existe. Roda a cada carregamento da
 * fila (mesmo desenho "calculada on-demand" do resto do arquivo) — o
 * `unique (clinic_id, item_id)` da tabela garante que chamadas concorrentes
 * não dupliquem assignment pro mesmo item.
 *
 * Muta e devolve os próprios itens (evita recriar os objetos e perder
 * qualquer campo extra que outra categoria tenha colocado neles).
 */
async function attachQueueAssignments(
  supabase: Supa,
  clinicId: string,
  items: PendingQueueItem[],
): Promise<PendingQueueItem[]> {
  if (items.length === 0) return items;

  const { data: existing } = await supabase
    .from("pending_queue_assignments")
    .select("item_id, assigned_to, due_at, escalated_at, resolved_at, profiles(full_name)")
    .eq("clinic_id", clinicId)
    .in(
      "item_id",
      items.map((i) => i.id),
    );

  const existingByItemId = new Map((existing ?? []).map((row) => [row.item_id, row]));
  const missing = items.filter((item) => !existingByItemId.has(item.id));

  if (missing.length > 0) {
    // Regra de "plantão" documentada (§9.1 da tarefa): o sistema não tem
    // conceito de escala/plantão hoje, então o dono padrão de um item recém
    // detectado é, deterministicamente, o profile ativo mais antigo com
    // role='recepcao' — evita sortear um dono diferente a cada carregamento
    // de página enquanto ninguém reatribui manualmente.
    const { data: onDuty } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", clinicId)
      .eq("role", "recepcao")
      .eq("active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const now = Date.now();
    const inserts = missing.map((item) => ({
      clinic_id: clinicId,
      item_id: item.id,
      category: item.category,
      patient_id: item.patientId,
      assigned_to: onDuty?.id ?? null,
      due_at: new Date(now + DUE_MINUTES_BY_CATEGORY[item.category] * 60_000).toISOString(),
    }));

    // onConflict com ignoreDuplicates: se outra requisição concorrente já
    // inseriu o mesmo item_id entre a leitura acima e este insert, este
    // upsert não sobrescreve o assignment que já existe (não queremos
    // "resetar" due_at/assigned_to de um item que já tinha dono).
    const { data: inserted } = await supabase
      .from("pending_queue_assignments")
      .upsert(inserts, { onConflict: "clinic_id,item_id", ignoreDuplicates: true })
      .select("item_id, assigned_to, due_at, escalated_at, resolved_at, profiles(full_name)");

    for (const row of inserted ?? []) {
      existingByItemId.set(row.item_id, row);
    }
    // Se o upsert ignorou por já existir (corrida concorrente), o item ainda
    // não está em existingByItemId — os campos ficam null abaixo, o que é
    // seguro (próximo carregamento da página resolve).
  }

  const nowIso = new Date().toISOString();
  for (const item of items) {
    const row = existingByItemId.get(item.id);
    if (!row) continue;
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    item.assignedToId = row.assigned_to;
    item.assignedToName = profile?.full_name ?? null;
    item.dueAt = row.due_at;
    item.escalatedAt = row.escalated_at;
    item.overdue = !row.resolved_at && row.due_at < nowIso;
  }

  return items;
}

/**
 * Fila única de pendências da recepção (§9.1), ordenada por urgência —
 * agrega as 6 categorias que o PRD descreve pra home da recepção. Cada
 * categoria já tem sua função/regra de negócio própria e testada em outro
 * lugar do app (guia vencendo, cadastro incompleto, evolução atrasada); esta
 * função só junta e ordena pra exibição, sem duplicar regra.
 */
/**
 * Separa as duas filas da Recepção, sem sobreposição:
 *  - "Autorizações": lead do WhatsApp ainda sem prontuário (paciente "interessado"
 *    ou sem cadastro) que espera documentos/autorização do plano, até receber o
 *    ok de agendamento — mais o devolvido pela Supervisão;
 *  - "Pendências": só paciente COM prontuário (documento vencido, guia vencendo,
 *    falta sem motivo, remarcação, renovação, cadastro incompleto etc.).
 * Item fora das duas (contato do portal sem prontuário; interessado sem retorno)
 * não aparece em nenhuma — ver isAuthorizationQueueItem/isPendingQueueItem.
 */
export function isAuthorizationQueueItem(item: PendingQueueItem): boolean {
  // Paciente cadastrado direto pela recepção: tem prontuário, mas espera a guia e vive na Fila de entrada.
  if (item.category === "paciente_aguardando_plano") return true;
  const draft = item.draft;
  if (!draft || draft.source !== "whatsapp") return false;
  return !hasMedicalRecord(item) || Boolean(draft.pipeline.returned);
}

/** Paciente já com prontuário: tem cadastro e deixou de ser "interessado". */
function hasMedicalRecord(item: PendingQueueItem): boolean {
  if (item.draft) return Boolean(item.draft.patientId) && item.draft.patientStatus !== null && item.draft.patientStatus !== "interessado";
  return item.category !== "interessado_sem_retorno";
}

export function isPendingQueueItem(item: PendingQueueItem): boolean {
  return hasMedicalRecord(item) && !isAuthorizationQueueItem(item);
}

export async function getReceptionQueue(supabase: Supa, clinicId: string = DEV_CLINIC_ID): Promise<PendingQueueItem[]> {
  const [
    expiringAuths,
    pendingPatients,
    overdueNotes,
    expiredDocuments,
    unansweredInteressados,
    autoFaltas,
    rescheduleRequests,
    renewalRequests,
    pendingRegistrationDrafts,
    unconfirmedCheckins,
    directPatients,
  ] = await Promise.all([
    getExpiringAuthorizations(supabase, clinicId),
    getPendingPatients(supabase, 3),
    listOverdueSessionNotes(supabase),
    getExpiredDocuments(supabase, clinicId),
    getUnansweredInteressados(supabase, clinicId),
    getAutoFaltasSemMotivo(supabase, clinicId),
    getPendingRescheduleRequests(supabase, clinicId),
    getAuthorizationRenewalRequests(supabase, clinicId),
    getPendingRegistrationDrafts(supabase, clinicId),
    getUnconfirmedCheckins(supabase, clinicId),
    getDirectPatientsAwaitingPlan(supabase, clinicId),
  ]);

  const items: PendingQueueItem[] = [];
  // Quem já é item da Fila de entrada não repete como "cadastro incompleto" depois de 3 dias parado.
  const directPatientIds = new Set(directPatients.map((p) => p.patientId));

  for (const g of expiringAuths.filter((a) => a.reason === "vencendo").sort((a, b) => a.validTo.localeCompare(b.validTo))) {
    items.push({
      id: g.id ? `guia-vence-${g.id}` : `guia-vence-${g.patientId}-${g.validTo}`,
      category: "guia_vencendo",
      categoryLabel: CATEGORY_LABEL.guia_vencendo,
      patientId: g.patientId,
      patientName: g.patientName,
      detail: `${g.insurerName} · vence em ${new Date(`${g.validTo}T00:00:00`).toLocaleDateString("pt-BR")}`,
      urgencyLabel: g.validTo,
      href: `/recepcao/pacientes/${g.patientId}`,
    });
  }

  for (const g of expiringAuths
    .filter((a) => a.reason === "poucas_sessoes")
    .sort((a, b) => a.sessionsAuthorized - a.sessionsUsed - (b.sessionsAuthorized - b.sessionsUsed))) {
    items.push({
      id: g.id ? `guia-poucas-${g.id}` : `guia-poucas-${g.patientId}-${g.validTo}`,
      category: "guia_poucas_sessoes",
      categoryLabel: CATEGORY_LABEL.guia_poucas_sessoes,
      patientId: g.patientId,
      patientName: g.patientName,
      detail: `${g.insurerName} · ${g.sessionsUsed} de ${g.sessionsAuthorized} sessões usadas`,
      urgencyLabel: `${g.sessionsAuthorized - g.sessionsUsed} restantes`,
      href: `/recepcao/pacientes/${g.patientId}`,
    });
  }

  for (const p of pendingPatients.filter((x) => !directPatientIds.has(x.id))) {
    items.push({
      id: `cadastro-${p.id}`,
      category: "cadastro_incompleto",
      categoryLabel: CATEGORY_LABEL.cadastro_incompleto,
      patientId: p.id,
      patientName: p.full_name,
      patientStatus: p.status,
      detail: `Parado há ${p.daysSinceCreated} dia(s)`,
      urgencyLabel: `${p.daysSinceCreated}d`,
      // Interessado não tem prontuário (nem aparece em Pacientes): a ação de guia fica no próprio item.
      href: p.status === "interessado" ? "/recepcao/pacientes/pendencias" : `/recepcao/pacientes/${p.id}`,
    });
  }

  for (const n of overdueNotes) {
    items.push({
      id: `evolucao-${n.appointmentId}`,
      category: "evolucao_atrasada",
      categoryLabel: CATEGORY_LABEL.evolucao_atrasada,
      patientId: null,
      patientName: n.patientName,
      detail: `${n.therapistName} · sessão de ${new Date(n.startsAt).toLocaleDateString("pt-BR")}`,
      urgencyLabel: `${n.hoursOverdue}h atrasada`,
      href: `/recepcao`,
    });
  }

  for (const d of expiredDocuments.sort((a, b) => b.daysExpired - a.daysExpired)) {
    items.push({
      id: `documento-${d.patientId}-${d.categoryLabel}-${d.validUntil}`,
      category: "documento_vencido",
      categoryLabel: CATEGORY_LABEL.documento_vencido,
      patientId: d.patientId,
      patientName: d.patientName,
      detail: `${d.categoryLabel} · venceu em ${new Date(`${d.validUntil}T00:00:00`).toLocaleDateString("pt-BR")}`,
      urgencyLabel: `${d.daysExpired}d vencido`,
      href: `/recepcao/pacientes/${d.patientId}`,
    });
  }

  for (const l of unansweredInteressados) {
    items.push({
      id: `interessado-${l.patientId}`,
      category: "interessado_sem_retorno",
      categoryLabel: CATEGORY_LABEL.interessado_sem_retorno,
      patientId: l.patientId,
      patientName: l.patientName,
      detail: `Cadastrado há ${l.minutesWaiting} min sem retorno`,
      urgencyLabel: `${l.minutesWaiting}min`,
      href: "/recepcao/pacientes?filtro=pendencias",
    });
  }

  for (const f of autoFaltas.sort((a, b) => b.minutesAgo - a.minutesAgo)) {
    items.push({
      id: `falta-auto-${f.appointmentId}`,
      category: "falta_sem_motivo",
      categoryLabel: CATEGORY_LABEL.falta_sem_motivo,
      patientId: f.patientId,
      patientName: f.patientName,
      detail: `Sessão de ${new Date(f.startsAt).toLocaleString("pt-BR")} sem check-in`,
      urgencyLabel: `${f.minutesAgo}min`,
      href: `/recepcao/pacientes/${f.patientId}`,
      appointmentId: f.appointmentId,
    });
  }

  for (const r of rescheduleRequests) {
    items.push({
      id: `remarcacao-${r.id}`,
      category: "remarcacao_solicitada",
      categoryLabel: CATEGORY_LABEL.remarcacao_solicitada,
      patientId: r.patientId,
      patientName: r.patientName,
      detail: r.message,
      urgencyLabel: new Date(r.createdAt).toLocaleDateString("pt-BR"),
      href: `/recepcao/pacientes/${r.patientId}`,
      rescheduleRequestId: r.id,
    });
  }

  for (const r of renewalRequests) {
    items.push({
      id: `renovacao-${r.id}`,
      category: "renovacao_solicitada",
      categoryLabel: CATEGORY_LABEL.renovacao_solicitada,
      patientId: r.patientId,
      patientName: r.patientName,
      detail: `${r.insurerName} · ${r.status === "solicitada_convenio" ? "solicitada ao plano de saúde" : "aguardando início"}`,
      urgencyLabel: new Date(r.createdAt).toLocaleDateString("pt-BR"),
      href: `/recepcao/pacientes/${r.patientId}`,
      renewalRequestId: r.id,
      renewalPending: r.pendingGuide ? { ...r.pendingGuide, insurerName: r.insurerName } : undefined,
    });
  }

  for (const d of pendingRegistrationDrafts) {
    items.push({
      id: `cadastro-ia-${d.id}`,
      category: "cadastro_assistido_ia",
      categoryLabel: CATEGORY_LABEL.cadastro_assistido_ia,
      patientId: d.patientId,
      patientName: d.patientName ?? (d.sourcePhone ? formatPhoneDisplay(d.sourcePhone) : "Número novo"),
      detail: draftDetail(d),
      urgencyLabel: new Date(d.createdAt).toLocaleDateString("pt-BR"),
      href: `/recepcao/pre-cadastros/${d.id}`,
      draftId: d.id,
      draft: d,
    });
  }

  for (const p of directPatients) {
    items.push({
      id: `paciente-plano-${p.patientId}`,
      category: "paciente_aguardando_plano",
      categoryLabel: CATEGORY_LABEL.paciente_aguardando_plano,
      patientId: p.patientId,
      patientName: p.patientName,
      patientStatus: "avaliacao",
      detail: p.planKnown ? `${p.planLabel} · falta a guia autorizada` : "Plano a definir",
      urgencyLabel: new Date(p.createdAt).toLocaleDateString("pt-BR"),
      href: `/recepcao/fila?item=${encodeURIComponent(`paciente-plano-${p.patientId}`)}`,
      directPatient: p,
    });
  }

  for (const c of unconfirmedCheckins.sort((a, b) => b.minutesWaiting - a.minutesWaiting)) {
    items.push({
      id: `chegada-${c.id}`,
      category: "chegada_nao_confirmada",
      categoryLabel: CATEGORY_LABEL.chegada_nao_confirmada,
      patientId: c.patientId,
      patientName: c.patientName,
      detail: `Senha ${c.ticketLabel} · aguardando na recepção`,
      urgencyLabel: `${c.minutesWaiting}min`,
      href: `/recepcao/chegadas`,
    });
  }

  return attachQueueAssignments(supabase, clinicId, items);
}
