export type ExtractedLeadInfo = {
  fullName: string;
  birthDate: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianRelationship: string;
  origin: string;
  chiefComplaint: string;
};

/** Arquivo que a família mandou por WhatsApp, já guardado no nosso Storage. */
type LeadDraftFile = {
  id: string;
  originalName: string | null;
  mimeType: string | null;
  detectedType: string | null;
};

/** Pré-cadastro aberto para o telefone da conversa (ver /recepcao/pre-cadastros). */
export type LeadDraftInfo = {
  id: string;
  status: string;
  files: LeadDraftFile[];
  /** true quando a IA ainda não leu os arquivos — a recepção precisa saber
   *  que os campos vazios não significam "documento sem dados". */
  awaitingExtraction: boolean;
};
