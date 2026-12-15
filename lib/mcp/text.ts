// Normalização de texto sem acento (mesma regra de lib/text-normalize.ts, duplicada aqui
// só para o módulo do MCP rodar sem alias "@/" — 2 linhas).
export const normalizeSearchText = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
