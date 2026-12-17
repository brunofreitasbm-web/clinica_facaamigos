export type AnamneseClinicalContext = {
  cid: string | null;
  supportLevel: string | null;
  comorbidities: string | null;
  medication: string | null;
  allergies: string | null;
};

export type AnamneseRecord = {
  id: string;
  conductedAt: string;
  dateLabel: string;
  evaluatorName: string;
  freeText: string | null;
  structured: Record<string, string | null>;
  presentedPillars: boolean;
  presentedAbsencePolicy: boolean;
  presentedProtocols: boolean;
  clinical?: AnamneseClinicalContext | null;
};

export type AnamneseSection = {
  title: string;
  items: { label: string; value: string }[];
};

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeAnamneseStructured(raw: unknown): Record<string, string | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string | null> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    result[key] = clean(val);
  }
  return result;
}

/**
 * Definição única das seções da ficha: a mesma lista alimenta a leitura, a
 * edição por seção e a ação de servidor (lista branca de campos editáveis).
 * `patient` = coluna de `patients`; `structured` = chave de `anamneses.structured`.
 * A ordem segue a frequência de correção (Pareto): diagnóstico e queixa primeiro.
 */
export type AnamneseFieldDef = {
  key: string;
  label: string;
  target: "patient" | "structured";
  /** Coluna em `patients` (só para target "patient"). */
  column?: "cid" | "support_level" | "comorbidities" | "medication" | "allergies";
  multiline: boolean;
  placeholder?: string;
};

export type AnamneseSectionDef = {
  id: string;
  title: string;
  /** Rótulo curto do índice lateral. */
  short: string;
  fields: AnamneseFieldDef[];
};

export const ANAMNESE_SECTIONS: AnamneseSectionDef[] = [
  {
    id: "diagnostico",
    title: "Diagnóstico e Dados Clínicos",
    short: "Diagnóstico",
    fields: [
      { key: "cid", label: "CID", target: "patient", column: "cid", multiline: false, placeholder: "Ex.: F84.0" },
      { key: "support_level", label: "Nível de Suporte", target: "patient", column: "support_level", multiline: false, placeholder: "1, 2 ou 3" },
      { key: "comorbidities", label: "Comorbidades", target: "patient", column: "comorbidities", multiline: true },
      { key: "medication", label: "Medicação e Uso", target: "patient", column: "medication", multiline: true },
      { key: "allergies", label: "Alergias", target: "patient", column: "allergies", multiline: true },
    ],
  },
  {
    id: "queixa",
    title: "Queixa e História Atual",
    short: "Queixa",
    fields: [
      { key: "chief_complaint", label: "Queixa Principal", target: "structured", multiline: true },
      { key: "complaint_history", label: "História da Queixa", target: "structured", multiline: true },
    ],
  },
  {
    id: "desenvolvimento",
    title: "Histórico do Desenvolvimento",
    short: "Desenvolvimento",
    fields: [
      { key: "gestational_history", label: "Gestação e Parto", target: "structured", multiline: true },
      { key: "motor_development", label: "Desenvolvimento Motor", target: "structured", multiline: true },
      { key: "language_development", label: "Desenvolvimento da Linguagem", target: "structured", multiline: true },
      { key: "cognitive_development", label: "Desenvolvimento Cognitivo", target: "structured", multiline: true },
    ],
  },
  {
    id: "saude",
    title: "Histórico Médico e Saúde",
    short: "Saúde",
    fields: [
      { key: "allergies", label: "Alergias e Intolerâncias", target: "structured", multiline: true },
      { key: "medications", label: "Medicações em Uso", target: "structured", multiline: true },
      { key: "medical_history", label: "Cirurgias e Hospitalizações", target: "structured", multiline: true },
    ],
  },
  {
    id: "tratamentos",
    title: "Histórico de Tratamentos Anteriores",
    short: "Tratamentos",
    fields: [
      { key: "previous_treatments", label: "Terapias e Acompanhamentos Prévios", target: "structured", multiline: true },
      { key: "treatment_outcomes", label: "Resultados de Tratamentos Anteriores", target: "structured", multiline: true },
    ],
  },
  {
    id: "familia",
    title: "Contexto Familiar e Escolar",
    short: "Família e escola",
    fields: [
      { key: "family_composition", label: "Composição Familiar", target: "structured", multiline: true },
      { key: "routine", label: "Rotina Diária", target: "structured", multiline: true },
      { key: "school", label: "Situação Escolar", target: "structured", multiline: false },
    ],
  },
  {
    id: "prioridades",
    title: "Prioridades da Família",
    short: "Prioridades",
    fields: [{ key: "family_priorities", label: "Prioridades Relatadas", target: "structured", multiline: true }],
  },
];

export function findAnamneseSection(id: string): AnamneseSectionDef | undefined {
  return ANAMNESE_SECTIONS.find((sec) => sec.id === id);
}

/** Valor atual de um campo da seção (clínico em `patients`, o resto em `structured`). */
export function readAnamneseFieldValue(
  field: AnamneseFieldDef,
  structured: Record<string, string | null | undefined>,
  clinical: AnamneseClinicalContext | null | undefined,
): string | null {
  if (field.target === "structured") return clean(structured[field.key]);
  switch (field.column) {
    case "cid":
      return clean(clinical?.cid);
    case "support_level":
      return clean(clinical?.supportLevel);
    case "comorbidities":
      return clean(clinical?.comorbidities);
    case "medication":
      return clean(clinical?.medication);
    case "allergies":
      return clean(clinical?.allergies);
    default:
      return null;
  }
}

/** Só quem conduziu a anamnese pode retificá-la. */
export function canEditAnamnese(userId: string | null | undefined, conductedBy: string | null | undefined): boolean {
  return Boolean(userId) && Boolean(conductedBy) && userId === conductedBy;
}

/**
 * CID flexível na entrada (Postel): aceita minúsculas, sem ponto ("f840"),
 * prefixos "CID 10"/"CID 11" e vários códigos separados por vírgula, ponto e
 * vírgula, barra, "+" ou "e". Vale CID-10 (F84.0) e CID-11 (6A02.0), que a
 * clínica usa. Devolve o texto normalizado ("F84.0, 6A02.0") ou erro com a
 * próxima ação. Vazio é válido (limpa o campo).
 */
export function normalizeCid(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const text = raw.trim();
  if (!text) return { ok: true, value: null };
  const tokens = text
    .replace(/\bCID[\s-]*1[01]\b/gi, " ")
    .replace(/\bCID\b/gi, " ")
    .split(/\s*(?:,|;|\/|\+|\se\s)\s*|\s+/i)
    .map((t) => t.replace(/\s+/g, "").toUpperCase())
    .filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: "Digite o código do CID, por exemplo F84.0." };
  const out: string[] = [];
  for (const token of tokens) {
    const cid10 = /^([A-Z])(\d{2})\.?(\d{1,2})?$/.exec(token);
    const cid11 = /^(\d[A-Z][0-9A-Z]{2})\.?([0-9A-Z]{1,2})?$/.exec(token);
    let code: string | null = null;
    if (cid10) code = cid10[3] ? `${cid10[1]}${cid10[2]}.${cid10[3]}` : `${cid10[1]}${cid10[2]}`;
    else if (cid11) code = cid11[2] ? `${cid11[1]}.${cid11[2]}` : cid11[1];
    if (!code) return { ok: false, error: `CID "${token}" não é válido. Use o formato F84.0 (CID-10) ou 6A02.0 (CID-11).` };
    if (!out.includes(code)) out.push(code);
  }
  return { ok: true, value: out.join(", ") };
}

export function buildAnamneseSections(record: AnamneseRecord): AnamneseSection[] {
  const s = record.structured ?? {};
  const sections: AnamneseSection[] = [];
  for (const def of ANAMNESE_SECTIONS) {
    const items: { label: string; value: string }[] = [];
    for (const field of def.fields) {
      const value = readAnamneseFieldValue(field, s, record.clinical);
      if (value) items.push({ label: field.label, value });
    }
    if (items.length > 0) sections.push({ title: def.title, items });
  }
  return sections;
}

export function getPresentedItems(
  record: Pick<AnamneseRecord, "presentedPillars" | "presentedAbsencePolicy" | "presentedProtocols">,
): string[] {
  const items: string[] = [];
  if (record.presentedPillars) items.push("Pilares do método e estrutura do serviço");
  if (record.presentedAbsencePolicy) items.push("Prazos e política de faltas");
  if (record.presentedProtocols) items.push("Protocolos utilizados");
  return items;
}

export function getAnamneseSummary(record: Pick<AnamneseRecord, "structured" | "freeText">): string {
  const s = record.structured ?? {};
  return (
    clean(s.chief_complaint) ??
    clean(s.family_priorities) ??
    clean(record.freeText) ??
    "Registro de 1ª avaliação (anamnese)."
  );
}
