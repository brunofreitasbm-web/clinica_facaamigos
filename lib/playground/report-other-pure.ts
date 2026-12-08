/**
 * Contas do relatório para os protocolos além do VB-MAPP. Puro, sem banco.
 */
import { OTHER_PROTOCOLS, type OtherProtocolText } from "./report-other-texts.ts";
import { classify, compareMilestones, type Change, type Classification } from "./report-pure.ts";

/** Um domínio da avaliação, como vem de getPlaygroundDetail. */
export type ScoredArea = { protocol: string; area: string; items: { code: string; score: number }[] };

export type OtherResult = {
  key: string;
  label: string;
  definition: string;
  goal: string;
  points: number;
  /** Máximo possível nos itens pontuados. */
  max: number;
  /** Média na régua de 0 a 5, a mesma da classificação do VB-MAPP; null = não avaliado. */
  average: number | null;
  classification: Classification;
  nextItem: string | null;
};

export type ProtocolBlock = {
  text: OtherProtocolText;
  results: OtherResult[];
  /** Presente só na reavaliação. */
  previous?: { results: OtherResult[]; change: Change };
};

/** "A. Cooperação" -> "Cooperação": as letras do sistema não batem com as do instrumento original. */
const plain = (area: string) => area.replace(/^[A-Z]\. /, "");

function results(protocol: string, areas: ScoredArea[]): OtherResult[] {
  const { max, domains } = OTHER_PROTOCOLS[protocol];
  const own = new Map(areas.filter((a) => a.protocol === protocol).map((a) => [plain(a.area), a.items]));
  const groups = new Set(domains.filter((d) => own.has(d.name)).map((d) => d.group));
  return domains
    .filter((d) => groups.has(d.group))
    .map((d) => {
      const items = own.get(d.name) ?? [];
      const points = items.reduce((a, i) => a + i.score, 0);
      const average = items.length ? (points / (items.length * max)) * 5 : null;
      return {
        key: `${protocol}|${d.name}`,
        label: d.name,
        definition: d.definition,
        goal: d.goal,
        points,
        max: items.length * max,
        average,
        classification: classify(average),
        nextItem: items.find((i) => i.score < max)?.code ?? null,
      };
    });
}

const items = (protocol: string, areas: ScoredArea[]) =>
  areas
    .filter((a) => a.protocol === protocol)
    .flatMap((a) => a.items.map((i) => ({ domain: a.area, milestone: i.code, score: i.score })));

/** `older`: avaliações anteriores, da mais nova para a mais antiga. */
export function protocolBlocks(current: ScoredArea[], older: ScoredArea[][]): ProtocolBlock[] {
  return Object.entries(OTHER_PROTOCOLS).flatMap(([protocol, text]) => {
    const now = items(protocol, current);
    if (now.length === 0) return [];
    const before = older.find((areas) => items(protocol, areas).length > 0);
    return [
      {
        text,
        results: results(protocol, current),
        previous: before && {
          results: results(protocol, before),
          change: compareMilestones(items(protocol, before), now, text.max),
        },
      },
    ];
  });
}

export function percent(list: OtherResult[]) {
  const points = list.reduce((a, r) => a + r.points, 0);
  const max = list.reduce((a, r) => a + r.max, 0);
  return { points, max, value: max ? Math.round((points / max) * 100) : 0 };
}
