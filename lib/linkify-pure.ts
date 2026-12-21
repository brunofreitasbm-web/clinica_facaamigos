// lib/linkify-pure.ts
// Quebra um texto em pedaços de texto e de link, para os recados do mural da
// família mostrarem endereços clicáveis ("institutofacaamigos.com.br/direitos"
// ou "https://..."). Só gera links http(s); pontuação no fim fica fora do link.

export type LinkifyPart = { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

// Com https:// qualquer domínio vale (ex.: g.page/r/.../review); sem ele, só domínios conhecidos.
const URL_RE =
  /\bhttps?:\/\/[^\s]+|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com\.br|org\.br|gov\.br|com|org|net|br)\b(?:\/[^\s]*)?/gi;
const TRAILING_PUNCT = /[.,;:!?)\]"'»]+$/;

export function linkify(text: string): LinkifyPart[] {
  const parts: LinkifyPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    // E-mail (contato@dominio.com.br) não vira link de site.
    if (start > 0 && text[start - 1] === "@") continue;
    const raw = match[0].replace(TRAILING_PUNCT, "");
    if (!raw) continue;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    parts.push({ kind: "link", text: raw, href });
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}
