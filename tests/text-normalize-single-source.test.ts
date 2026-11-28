// tests/text-normalize-single-source.test.ts
// Caracterização: cada cópia antiga de "texto sem acento" (oráculo, colada como
// estava; a faixa de marcas era escrita com os bytes literais U+0300-U+036F,
// aqui escrita como ̀-ͯ, que é a mesma classe) rende exatamente o
// mesmo que a versão baseada em lib/text-normalize.ts, numa grade ampla de
// entradas: todos os code points do BMP, combinações de marcas, espaços,
// maiúsculas, acentos, emoji e pontuação.
import test from "node:test";
import assert from "node:assert/strict";

import { normalizeSearchText, slugifyLabel, stripDiacritics } from "../lib/text-normalize.ts";
import { normalizeSearch } from "../app/recepcao/pacientes/pendencias/queue-filters-pure.ts";
import { normalizeReply } from "../lib/evaluation-offer-reply-pure.ts";
import { normalizeMenuText } from "../lib/welcome-menu-pure.ts";
import { firstNameKey } from "../lib/patient-duplicates-pure.ts";

const FIXED = [
  "", " ", "   ", "\t\n", "abc", "ABC", "João", "  JOÃO da Silva  ", "Ação Çedilha", "ÀÉÎÕÜ àéîõü",
  "Maria  José", "é", "́", "́a", " ́ a ́ ", "İstanbul", "ΣΊΣΥΦΟΣ", "ß", "ǅ",
  "Ñandú", "naïve café", "1ª avaliação", "R$ 10,50", "a_b-c.d/e:f", "🙂 ok 👍", "↩️ menu *1*",
  " nbsp ", " em ", "﻿bom", "Crème Brûlée", "Ǻ", "ǖ", "한글", "ｱｲｳ", "ﬁ", "①",
  "Plano de Saúde S.A. Ltda", "_x_", "__a__b__", "A".repeat(60), "ção ".repeat(30),
  "क्षि", "שָׁלוֹם", "ก้", "̀ͯ", "aͅb", "᪰x", "⃐x",
];

function buildGrid(): string[] {
  const out = [...FIXED];
  for (let cp = 0; cp <= 0xffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const c = String.fromCodePoint(cp);
    out.push(c, ` ${c} `, `a${c}B`, `${c}́ `, ` ́${c}`);
  }
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pool = "aAeEçÇãÃ é́ ̀̃ _-.,/ 09İΣσς \t".split("");
  for (let i = 0; i < 3000; i++) {
    let s = "";
    const n = Math.floor(rnd() * 12);
    for (let j = 0; j < n; j++) s += pool[Math.floor(rnd() * pool.length)];
    out.push(s);
  }
  return out;
}
const GRID = buildGrid();

function same(label: string, oracle: (s: string) => string, current: (s: string) => string) {
  test(label, () => {
    for (const s of GRID) assert.equal(current(s), oracle(s), `entrada ${JSON.stringify(s)}`);
  });
}

const M = /[\u0300-\u036f]/g;

// --- grupo busca: minúsculo + sem acento + trim -----------------------------
const oracleNfdFirst = (s: string) => s.normalize("NFD").replace(M, "").toLowerCase().trim();
const oracleLowerFirst = (s: string) => s.toLowerCase().normalize("NFD").replace(M, "").trim();

same("normalizeSearchText == patient-search/fila-model/playground (NFD, strip, lower, trim)", oracleNfdFirst, normalizeSearchText);
same("normalizeSearchText == queue-filters/anamnesis/preanamnesis (lower, NFD, strip, trim)", oracleLowerFirst, normalizeSearchText);
same("normalizeSearch real de queue-filters-pure == oráculo", oracleLowerFirst, normalizeSearch);

test("variante tolerante a null/undefined: (t || '') + lower, NFD, strip, trim", () => {
  const oracle = (t: string | null | undefined) => (t || "").toLowerCase().normalize("NFD").replace(M, "").trim();
  const current = (t: string | null | undefined) => normalizeSearchText(t || "");
  for (const v of [null, undefined, ""]) assert.equal(current(v), oracle(v));
  for (const s of GRID) assert.equal(current(s), oracle(s));
});

// --- stripDiacritics isolado e encadeamentos --------------------------------
same(
  "job-inquiry: NFD, strip, lower",
  (s) => s.normalize("NFD").replace(M, "").toLowerCase(),
  (s) => stripDiacritics(s).toLowerCase(),
);

same(
  "greeting / faq-rules / twilio-faq planName: NFD, strip, lower, não-alnum vira espaço, trim",
  (s) => s.normalize("NFD").replace(M, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
  (s) => stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
);

const oracleReply = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(M, "").replace(/[^a-z0-9 :/]/g, " ").replace(/\s+/g, " ").trim();
same("evaluation-offer-reply normalizeReply real == oráculo", oracleReply, normalizeReply);
same(
  "evaluation-offer-reply: forma nova",
  oracleReply,
  (s) => stripDiacritics(s.toLowerCase()).replace(/[^a-z0-9 :/]/g, " ").replace(/\s+/g, " ").trim(),
);

same(
  "human-request / handoff-resume: lower, NFD, strip, não-alnum, \\s+, trim",
  (s) => s.toLowerCase().normalize("NFD").replace(M, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim(),
  (s) => stripDiacritics(s.toLowerCase()).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim(),
);

const oracleMenu = (raw: string) =>
  raw.toLowerCase().normalize("NFD").replace(M, "").replace(/[↩️*_~]/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
same("welcome-menu normalizeMenuText real == oráculo", oracleMenu, normalizeMenuText);
same(
  "welcome-menu: forma nova",
  oracleMenu,
  (raw) => stripDiacritics(raw.toLowerCase()).replace(/[↩️*_~]/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(),
);

same(
  "document-extraction stripAccents",
  (s) =>
    s.toLowerCase().normalize("NFD").replace(M, "").replace(/\b(plano|saude|convenio|de|do|da|s\.?a\.?|ltda)\b/g, "").replace(/[^a-z0-9]/g, "").trim(),
  (s) =>
    stripDiacritics(s.toLowerCase()).replace(/\b(plano|saude|convenio|de|do|da|s\.?a\.?|ltda)\b/g, "").replace(/[^a-z0-9]/g, "").trim(),
);

same(
  "patient-duplicates strip: lower, NFD, strip, \\s+, trim",
  (s) => s.toLowerCase().normalize("NFD").replace(M, "").replace(/\s+/g, " ").trim(),
  (s) => stripDiacritics(s.toLowerCase()).replace(/\s+/g, " ").trim(),
);
test("firstNameKey real continua canônico após a troca", () => {
  assert.equal(firstNameKey("Sophia"), firstNameKey("Sofia"));
  assert.equal(firstNameKey("João"), firstNameKey("Joao"));
});

same(
  "checkin-match normalizeName: NFD, strip, lower, trim, \\s+",
  (s) => s.normalize("NFD").replace(M, "").toLowerCase().trim().replace(/\s+/g, " "),
  (s) => stripDiacritics(s).toLowerCase().trim().replace(/\s+/g, " "),
);

same(
  "draft-merge normalizeName: lower, NFD, strip, não-alnum, trim, \\s+",
  (s) => s.toLowerCase().normalize("NFD").replace(M, "").replace(/[^a-z0-9\s]/g, " ").trim().replace(/\s+/g, " "),
  (s) => stripDiacritics(s.toLowerCase()).replace(/[^a-z0-9\s]/g, " ").trim().replace(/\s+/g, " "),
);

same(
  "bi-checkin patientDedupeKey: NFD, strip, lower, \\s+, trim",
  (s) => s.normalize("NFD").replace(M, "").toLowerCase().replace(/\s+/g, " ").trim(),
  (s) => stripDiacritics(s).toLowerCase().replace(/\s+/g, " ").trim(),
);

same(
  "availability-manager normalize: toLocaleLowerCase(pt-BR), NFD, strip",
  (s) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(M, ""),
  (s) => stripDiacritics(s.toLocaleLowerCase("pt-BR")),
);

// --- slugify (3 cópias idênticas: especialidades, comportamentos, intervencoes) ---
same(
  "slugifyLabel == slugify das 3 actions de cadastros",
  (label) => label.normalize("NFD").replace(M, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40),
  slugifyLabel,
);
