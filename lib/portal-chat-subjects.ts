export const PORTAL_CHAT_SUBJECTS = [
  "duvida_clinica",
  "agenda",
  "relatorio",
  "financeiro",
  "outro",
] as const;

export type PortalChatSubject = (typeof PORTAL_CHAT_SUBJECTS)[number];

export const PORTAL_CHAT_SUBJECT_LABEL: Record<PortalChatSubject, string> = {
  duvida_clinica: "Dúvida clínica",
  agenda: "Agenda",
  relatorio: "Relatório",
  financeiro: "Financeiro",
  outro: "Outro",
};

export function normalizePortalChatSubject(raw: string | null | undefined): PortalChatSubject | null {
  if (!raw) return null;
  return (PORTAL_CHAT_SUBJECTS as readonly string[]).includes(raw) ? (raw as PortalChatSubject) : null;
}

export function portalChatSubjectLabel(raw: string | null | undefined): string | null {
  const key = normalizePortalChatSubject(raw);
  return key ? PORTAL_CHAT_SUBJECT_LABEL[key] : null;
}

/** Limite de anexo no chat interno do portal (10 MB). */
export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
