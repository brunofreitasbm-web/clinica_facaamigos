// lib/mural-poll-pure.ts
// Regras puras da enquete de um toque do mural da família: validação das
// opções, placar com participação e o comparativo com a enquete anterior
// (regra 1 do projeto: todo indicador carrega uma referência).

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 4;
export const POLL_OPTION_MAX_LENGTH = 60;

export type PollOptionsResult = { ok: true; options: string[] } | { ok: false; error: string };

/** Limpa e valida as opções digitadas pelo gestor (2 a 4, sem repetir, até 60 letras cada). */
export function normalizePollOptions(raw: readonly string[]): PollOptionsResult {
  const options = raw.map((o) => o.trim()).filter((o) => o !== "");
  if (options.length < POLL_MIN_OPTIONS) return { ok: false, error: "A enquete precisa de pelo menos 2 opções." };
  if (options.length > POLL_MAX_OPTIONS) return { ok: false, error: "A enquete aceita no máximo 4 opções." };
  if (options.some((o) => o.length > POLL_OPTION_MAX_LENGTH)) {
    return { ok: false, error: `Cada opção pode ter até ${POLL_OPTION_MAX_LENGTH} letras.` };
  }
  const seen = new Set(options.map((o) => o.toLocaleLowerCase("pt-BR")));
  if (seen.size !== options.length) return { ok: false, error: "Tem opções repetidas. Deixe cada uma diferente." };
  return { ok: true, options };
}

export type PollSummary = {
  rows: { label: string; votes: number; pct: number }[];
  total: number;
  participationPct: number;
};

/** Votos por opção (% sobre os votos) e participação (votantes sobre as famílias que receberam). */
export function pollSummary(
  options: readonly string[],
  votes: readonly { option_index: number; votes: number }[],
  delivered: number,
): PollSummary {
  const byIndex = new Map(votes.map((v) => [v.option_index, v.votes]));
  const total = options.reduce((sum, _, i) => sum + (byIndex.get(i) ?? 0), 0);
  const rows = options.map((label, i) => {
    const v = byIndex.get(i) ?? 0;
    return { label, votes: v, pct: total > 0 ? Math.round((v / total) * 100) : 0 };
  });
  return { rows, total, participationPct: delivered > 0 ? Math.round((total / delivered) * 100) : 0 };
}

/** Linha compacta do comparativo de participação com a enquete anterior (pontos percentuais). */
export function participationComparison(current: number, previous: number | null): string {
  if (previous === null) return "Primeira enquete, sem comparação ainda";
  const diff = Math.round(current - previous);
  if (diff === 0) return "= igual à enquete anterior";
  const abs = Math.abs(diff);
  const unit = abs === 1 ? "ponto" : "pontos";
  return `${diff > 0 ? "▲" : "▼"} ${abs} ${unit} vs. enquete anterior`;
}
