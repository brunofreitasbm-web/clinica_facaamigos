/**
 * Checklist do avaliador na sessão de devolutiva (deliberação de 17/12/2026).
 * A disponibilidade de turno é coletada no próprio painel (seletor de dias e
 * turnos) e alimenta o rascunho do PTS; aqui ficam os demais itens.
 */
export const DEVOLUTIVA_CHECKLIST = [
  { key: "relatorio", group: "Informar aos pais", label: "Expliquei o relatório de avaliação" },
  { key: "pei", group: "Informar aos pais", label: "Expliquei o PEI: o que a criança vai trabalhar e desenvolver" },
  { key: "mural", group: "Informar aos pais", label: "Informei o acesso ao mural da família" },
  { key: "pts_mural", group: "Informar aos pais", label: "Informei que o PTS (calendário de sessões) chegará no mural da família" },
  { key: "termo", group: "Coletar dos pais", label: "Coletei o termo de recebimento do relatório (última página do relatório entregue)" },
] as const;

export type DevolutivaChecklistKey = (typeof DEVOLUTIVA_CHECKLIST)[number]["key"];

/** Confere o que veio da tela: chaves desconhecidas são ignoradas; faltando item, devolve a lista do que falta. */
export function validateDevolutivaChecklist(
  checked: readonly string[],
): { ok: true; done: DevolutivaChecklistKey[] } | { ok: false; error: string; missing: string[] } {
  const set = new Set(checked);
  const missing = DEVOLUTIVA_CHECKLIST.filter((i) => !set.has(i.key)).map((i) => i.label);
  if (missing.length > 0) {
    return { ok: false, missing, error: `Falta marcar no checklist: ${missing.join("; ")}.` };
  }
  return { ok: true, done: DEVOLUTIVA_CHECKLIST.map((i) => i.key) };
}
