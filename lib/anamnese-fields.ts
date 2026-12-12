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

export function buildAnamneseSections(record: AnamneseRecord): AnamneseSection[] {
  const s = record.structured ?? {};
  const c = record.clinical;

  const candidates: { title: string; fields: [string, string | null | undefined][] }[] = [
    {
      title: "Diagnóstico e Dados Clínicos",
      fields: [
        ["CID", c?.cid],
        ["Nível de Suporte", c?.supportLevel],
        ["Comorbidades", c?.comorbidities],
        ["Medicação e Uso", c?.medication],
        ["Alergias", c?.allergies],
      ],
    },
    {
      title: "Queixa e História Atual",
      fields: [
        ["Queixa Principal", s.chief_complaint],
        ["História da Queixa", s.complaint_history],
      ],
    },
    {
      title: "Histórico do Desenvolvimento",
      fields: [
        ["Gestação e Parto", s.gestational_history],
        ["Desenvolvimento Motor", s.motor_development],
        ["Desenvolvimento da Linguagem", s.language_development],
        ["Desenvolvimento Cognitivo", s.cognitive_development],
      ],
    },
    {
      title: "Histórico Médico e Saúde",
      fields: [
        ["Alergias e Intolerâncias", s.allergies],
        ["Medicações em Uso", s.medications],
        ["Cirurgias e Hospitalizações", s.medical_history],
      ],
    },
    {
      title: "Histórico de Tratamentos Anteriores",
      fields: [
        ["Terapias e Acompanhamentos Prévios", s.previous_treatments],
        ["Resultados de Tratamentos Anteriores", s.treatment_outcomes],
      ],
    },
    {
      title: "Contexto Familiar e Escolar",
      fields: [
        ["Composição Familiar", s.family_composition],
        ["Rotina Diária", s.routine],
        ["Situação Escolar", s.school],
      ],
    },
    {
      title: "Prioridades da Família",
      fields: [["Prioridades Relatadas", s.family_priorities]],
    },
  ];

  const sections: AnamneseSection[] = [];
  for (const candidate of candidates) {
    const items: { label: string; value: string }[] = [];
    for (const [label, rawValue] of candidate.fields) {
      const value = clean(rawValue);
      if (value) items.push({ label, value });
    }
    if (items.length > 0) {
      sections.push({ title: candidate.title, items });
    }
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
