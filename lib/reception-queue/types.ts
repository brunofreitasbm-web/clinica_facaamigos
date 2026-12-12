import type { DirectPatientAwaitingPlan } from "@/lib/direct-patient-queue-pure";
import type { PendingRegistrationDraft } from "./draft-types";
import type { RenewalPendingGuide } from "./renewal-requests";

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
  | "paciente_aguardando_plano"
  | "sessao_sem_guia";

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
  /** Preenchido em sessao_sem_guia e falta_sem_motivo; nesta — id do appointment pra ação de definir motivo/desfazer. */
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
