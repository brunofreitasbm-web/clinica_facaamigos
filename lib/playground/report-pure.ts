/**
 * Contas do relatório psicológico: pontos, classificação, PEI, encaminhamentos
 * e comparação entre avaliações. Puro, sem banco.
 */
import { DOMAINS, type DomainText } from "./report-protocol-texts.ts";

export type Level = 1 | 2 | 3;
/** Marco pontuado. `milestone` é a posição no domínio (1 a 15); `score` é a nota do sistema (0, 1, 2). */
export type Milestone = { domain: string; level: Level; milestone: number; score: 0 | 1 | 2 };

export type Classification =
  | "consolidado"
  | "avançado"
  | "intermediário, em aquisição"
  | "inicial, emergente"
  | "não demonstrado"
  | "não avaliado";

export type DomainResult = {
  text: DomainText;
  points: number;
  /** Pontos por nível; null = nível sem nenhum marco pontuado. */
  byLevel: Record<Level, number | null>;
  /** Média de 0 a 5 nos níveis pontuados; null = domínio não avaliado. */
  average: number | null;
  classification: Classification;
  nextMilestone: number | null;
};

/** Faixas provisórias, a confirmar com a psicóloga. */
export function classify(average: number | null): Classification {
  if (average === null) return "não avaliado";
  if (average >= 4.5) return "consolidado";
  if (average >= 3.5) return "avançado";
  if (average >= 2) return "intermediário, em aquisição";
  if (average > 0) return "inicial, emergente";
  return "não demonstrado";
}

/** 4.5 -> "4,5" */
export const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export function domainResults(milestones: Milestone[]): DomainResult[] {
  return DOMAINS.map((text) => {
    const own = milestones.filter((m) => m.domain === text.key);
    const byLevel = { 1: null, 2: null, 3: null } as Record<Level, number | null>;
    for (const m of own) byLevel[m.level] = (byLevel[m.level] ?? 0) + m.score / 2;
    const scored = Object.values(byLevel).filter((v) => v !== null);
    const points = scored.reduce((a, b) => a + b, 0);
    const average = scored.length ? points / scored.length : null;
    const pending = own.filter((m) => m.score < 2).map((m) => m.milestone);
    return {
      text,
      points,
      byLevel,
      average,
      classification: classify(average),
      nextMilestone: pending.length ? Math.min(...pending) : null,
    };
  });
}

export function totals(results: DomainResult[]) {
  const level = (l: Level) => {
    const scored = results.filter((r) => r.byLevel[l] !== null);
    return {
      points: scored.length ? scored.reduce((a, r) => a + (r.byLevel[l] ?? 0), 0) : null,
      max: results.filter((r) => r.text.levels.includes(l)).length * 5,
    };
  };
  const levels = { 1: level(1), 2: level(2), 3: level(3) };
  const evaluated = results.filter((r) => r.average !== null);
  return {
    points: results.reduce((a, r) => a + r.points, 0),
    max: 170,
    levels,
    evaluatedDomains: evaluated.length,
    totalDomains: results.length,
    // Nível mais baixo pontuado que ainda não está completo.
    workingLevel:
      ([1, 2, 3] as const).find((l) => levels[l].points !== null && levels[l].points < levels[l].max) ??
      ([3, 2, 1] as const).find((l) => levels[l].points !== null) ??
      1,
  };
}

const THERAPIES: { name: string; focus: string; domains: "all" | string[] }[] = [
  { name: "Terapia ABA", focus: "intervenção comportamental: comunicação funcional, autonomia e ampliação de repertório", domains: "all" },
  { name: "Psicologia", focus: "acompanhamento psicológico, regulação emocional e suporte em diferentes fases da vida", domains: ["Comportamento social e brincar social", "Comportamento em grupo"] },
  { name: "Fonoaudiologia", focus: "linguagem, fala, comunicação alternativa, deglutição e seletividade oral-motora", domains: ["Mando", "Tato", "Resposta de ouvinte", "Ecoico", "Vocalização espontânea", "LRFFC", "Intraverbal", "Estrutura linguística"] },
  { name: "Musicoterapia", focus: "comunicação, interação, atenção e expressão emocional por meio da música", domains: ["Vocalização espontânea", "Comportamento social e brincar social"] },
  { name: "Treino de Habilidades Sociais", focus: "conversação, regras sociais e amizade, em grupo ou individual", domains: ["Comportamento social e brincar social", "Comportamento em grupo"] },
  // Focos das três abaixo não estão no modelo validado: a psicóloga confere.
  { name: "Terapia Ocupacional", focus: "percepção, brincar funcional e autonomia nas atividades do dia a dia", domains: ["Percepção visual e pareamento", "Brincar independente"] },
  { name: "Psicomotricidade", focus: "coordenação, esquema corporal e imitação de movimentos", domains: ["Imitação motora"] },
  { name: "Psicopedagogia", focus: "pré-requisitos e habilidades iniciais de leitura, escrita e matemática", domains: ["Leitura", "Escrita", "Matemática"] },
];

/** ABA entra por qualquer domínio não consolidado; as demais, só abaixo de "avançado". */
export function suggestReferrals(results: { average: number | null; text: { key: string; label: string } }[]) {
  return THERAPIES.flatMap(({ name, focus, domains }) => {
    const reasons = results.filter(
      (r) =>
        r.average !== null &&
        (domains === "all" ? r.average < 4.5 : domains.includes(r.text.key) && r.average < 3.5),
    );
    return reasons.length ? [{ name, focus, reasons }] : [];
  });
}

export type Change = { gained: number; advanced: number; kept: number; regressed: number; newlyEvaluated: number };

type Scored = { domain: string; milestone: number | string; score: number };

/** Compara marco a marco; o que não foi pontuado antes conta à parte. */
export function compareMilestones(
  previous: Scored[],
  current: Scored[],
  /** Nota máxima do item. */
  max = 2,
): Change {
  const before = new Map(previous.map((m) => [`${m.domain}|${m.milestone}`, m.score]));
  const change: Change = { gained: 0, advanced: 0, kept: 0, regressed: 0, newlyEvaluated: 0 };
  for (const m of current) {
    const old = before.get(`${m.domain}|${m.milestone}`);
    if (old === undefined) change.newlyEvaluated++;
    else if (m.score === old) change.kept++;
    else if (m.score < old) change.regressed++;
    else if (m.score === max) change.gained++;
    else change.advanced++;
  }
  return change;
}
