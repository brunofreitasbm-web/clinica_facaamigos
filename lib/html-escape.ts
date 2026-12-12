// lib/html-escape.ts — escape de texto para HTML, sem dependências (usável em testes).
// Há três níveis porque as cópias antigas já divergiam: cada chamador mantém o seu.

/** Só `&`, `<` e `>` — para texto dentro de elementos. */
export function escapeHtmlText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Texto + aspas duplas (`"`). */
export function escapeHtmlDoubleQuotes(s: string): string {
  return escapeHtmlText(s).replace(/"/g, "&quot;");
}

/** Texto + aspas duplas + apóstrofo. */
export function escapeHtmlAllQuotes(s: string): string {
  return escapeHtmlDoubleQuotes(s).replace(/'/g, "&#39;");
}
