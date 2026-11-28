// lib/text-normalize.ts
// Fonte única das normalizações de texto sem acento. Sem dependências e sem
// alias `@/` para rodar em `node --test --experimental-strip-types`
// (tests/text-normalize-single-source.test.ts).

/** Remove marcas de acento (NFD + faixa U+0300–U+036F). Não altera caixa nem espaços. */
export function stripDiacritics(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Minúsculo, sem acento e sem espaços nas pontas: "  João " vira "joao". */
export function normalizeSearchText(text: string): string {
  return stripDiacritics(text.toLowerCase()).trim();
}

/** Identificador estável de rótulo: sem acento, minúsculo, `_` entre palavras, até 40 caracteres. */
export function slugifyLabel(label: string): string {
  return stripDiacritics(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}
