import type { MissingDocumentKey } from "@/lib/document-request-templates";
import type { LeadPendencies } from "@/lib/lead-pendencies";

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
