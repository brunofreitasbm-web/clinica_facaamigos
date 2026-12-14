export const DOCUMENT_REQUEST_TYPES = [
  "declaracao_comparecimento",
  "relatorio_escola",
  "relatorio_convenio",
  "outro",
] as const;

export type DocumentRequestType = (typeof DOCUMENT_REQUEST_TYPES)[number];

export const DOCUMENT_REQUEST_TYPE_LABEL: Record<DocumentRequestType, string> = {
  declaracao_comparecimento: "Declaração de comparecimento",
  relatorio_escola: "Relatório para escola",
  relatorio_convenio: "Relatório para convênio",
  outro: "Outro documento",
};

export const DOCUMENT_REQUEST_STATUSES = [
  "solicitado",
  "em_preparo",
  "disponivel",
  "recusado",
] as const;

export type DocumentRequestStatus = (typeof DOCUMENT_REQUEST_STATUSES)[number];

export const DOCUMENT_REQUEST_STATUS_LABEL: Record<DocumentRequestStatus, string> = {
  solicitado: "Solicitado",
  em_preparo: "Em preparo",
  disponivel: "Disponível",
  recusado: "Não atendido",
};

export function isValidDocumentRequestType(raw: string): raw is DocumentRequestType {
  return (DOCUMENT_REQUEST_TYPES as readonly string[]).includes(raw);
}

export function isValidDocumentRequestStatus(raw: string): raw is DocumentRequestStatus {
  return (DOCUMENT_REQUEST_STATUSES as readonly string[]).includes(raw);
}

export function canTransitionDocumentRequestStatus(
  from: DocumentRequestStatus,
  to: DocumentRequestStatus,
): boolean {
  if (from === to) return true;
  if (from === "solicitado") return to === "em_preparo" || to === "disponivel" || to === "recusado";
  if (from === "em_preparo") return to === "disponivel" || to === "recusado";
  return false;
}
