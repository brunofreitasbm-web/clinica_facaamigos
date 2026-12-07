// tests/middleware-route-access.test.ts
//
// Rotas de API que o middleware (lib/supabase/middleware.ts) não pode barrar:
//  - /api/google-calendar/reconcile: chamada pelo pg_cron sem cookie (autentica por x-cron-secret).
//  - /api/aba/session-note-voice: fetch do terapeuta logado; "/api" não está nos prefixos do papel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_PREFIXES, isSessionOnlyPath, SESSION_ONLY_PREFIXES } from "../lib/public-paths.ts";
import { isPathAllowedForRole } from "../lib/roles.ts";

const isPublic = (p: string) => PUBLIC_PREFIXES.some((x) => p === x || p.startsWith(`${x}/`));

test("/api/google-calendar/reconcile é público no middleware e exige x-cron-secret na rota", () => {
  assert.ok(isPublic("/api/google-calendar/reconcile"));
  const src = readFileSync("app/api/google-calendar/reconcile/route.ts", "utf8");
  assert.match(src, /cronRoute\(/);
  assert.ok(src.indexOf("cronRoute(") < src.indexOf("createAdminClient("));
});

test("/api/aba passa só com sessão, e a rota de voz confere a sessão", () => {
  assert.ok(isSessionOnlyPath("/api/aba/session-note-voice"));
  assert.ok(!isPublic("/api/aba/session-note-voice"));
  // sem o prefixo de sessão, o terapeuta seria redirecionado para a home
  assert.equal(isPathAllowedForRole("terapeuta", "/api/aba/session-note-voice"), false);
  const src = readFileSync("app/api/aba/session-note-voice/route.ts", "utf8");
  assert.match(src, /auth\.getUser\(\)/);
});

test("isSessionOnlyPath casa prefixo exato e subcaminho, não vizinho", () => {
  assert.ok(isSessionOnlyPath("/api/arquivos/x"));
  assert.ok(isSessionOnlyPath("/api/aba"));
  assert.ok(!isSessionOnlyPath("/api/abacaxi"));
  assert.ok(SESSION_ONLY_PREFIXES.includes("/api/ux-events"));
});

test("o middleware usa a lista compartilhada (sem cópia local)", () => {
  const src = readFileSync("lib/supabase/middleware.ts", "utf8");
  assert.match(src, /isSessionOnlyPath/);
  assert.doesNotMatch(src, /const SESSION_ONLY_PREFIXES/);
});

test("/api/bonus-widget passa só com sessão, confere o papel e não é cacheado", () => {
  assert.ok(isSessionOnlyPath("/api/bonus-widget"));
  assert.ok(!PUBLIC_PREFIXES.includes("/api/bonus-widget"));
  const rota = readFileSync("app/api/bonus-widget/route.ts", "utf8");
  assert.match(rota, /getMyBonusWidgetSummary\(\)/);
  assert.match(rota, /private, no-store/);
  const resumo = readFileSync("lib/bonus-widget-actions.ts", "utf8");
  assert.match(resumo, /auth\.getUser\(\)/);
  assert.match(resumo, /if \(!href\) return null;/);
});
