import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtmlText, escapeHtmlDoubleQuotes, escapeHtmlAllQuotes } from "../lib/html-escape.ts";

// Oráculos: cópias literais das implementações originais.
// Nível texto (&, <, >): lib/evaluation-offer-wave.ts e lib/evaluation-offer-pending-digest.ts
const origText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Nível aspas duplas: lib/evaluator-daily-digest.ts e lib/file-access-server.ts
const origDouble = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Nível todas as aspas: lib/evaluation-door-list-html.ts
const origAllDoor = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// Nível todas as aspas: lib/checkin-coupon-html.ts (formato encadeado em linhas)
function origAllCoupon(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const GRID = [
  "",
  " ",
  "texto simples",
  "João & Maria",
  "<script>alert('x')</script>",
  'aspas "duplas" e \'simples\'',
  "&amp; já escapado &lt;",
  "&&&<<<>>>\"\"\"'''",
  "açúcar ção ñ 日本 😀",
  "linha1\nlinha2\r\nlinha3\t",
  "<a href=\"x?a=1&b=2\">link</a>",
  "'",
  '"',
  "&#39; &quot;",
  "a".repeat(5000),
];

test("escapeHtmlText igual às cópias de evaluation-offer-wave e evaluation-offer-pending-digest", () => {
  for (const s of GRID) assert.equal(escapeHtmlText(s), origText(s));
});

test("escapeHtmlDoubleQuotes igual às cópias de evaluator-daily-digest e file-access-server", () => {
  for (const s of GRID) assert.equal(escapeHtmlDoubleQuotes(s), origDouble(s));
});

test("escapeHtmlAllQuotes igual às cópias de evaluation-door-list-html e checkin-coupon-html", () => {
  for (const s of GRID) {
    assert.equal(escapeHtmlAllQuotes(s), origAllDoor(s));
    assert.equal(escapeHtmlAllQuotes(s), origAllCoupon(s));
  }
});

test("os níveis continuam distintos (aspas só escapam nos níveis que já escapavam)", () => {
  assert.equal(escapeHtmlText(`"'`), `"'`);
  assert.equal(escapeHtmlDoubleQuotes(`"'`), `&quot;'`);
  assert.equal(escapeHtmlAllQuotes(`"'`), `&quot;&#39;`);
});
