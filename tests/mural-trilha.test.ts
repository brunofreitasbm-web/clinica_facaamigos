// tests/mural-trilha.test.ts
// Trilha de boas-vindas sugerida: ordem, ritmo de 2 por semana e travas de marca.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SUGGESTED_TRACK } from "../lib/mural-trilha.ts";
import { normalizePollOptions } from "../lib/mural-poll-pure.ts";
import { readFileSync } from "node:fs";
import { isFamilyCouponPost } from "../lib/mural-cupom-pure.ts";

test("posições 1 a 9 em ordem; o 1º sai logo e os outros alternam 3 e 4 dias", () => {
  assert.deepEqual(SUGGESTED_TRACK.map((t) => t.position), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(SUGGESTED_TRACK[0].gapDays, 0);
  for (const t of SUGGESTED_TRACK.slice(1)) assert.ok(t.gapDays === 3 || t.gapDays === 4, `post ${t.position}`);
});

test("começa pela Isabella e pelo Método FaçaAmigos", () => {
  assert.match(SUGGESTED_TRACK[0].body, /Isabella/);
  assert.match(SUGGESTED_TRACK[0].body, /Método FaçaAmigos/);
  assert.match(SUGGESTED_TRACK[1].body, /Método FaçaAmigos/);
});

test("travas: sem travessão, aniversário, preço ou telefone; Playground e Circuito em posts separados", () => {
  for (const t of SUGGESTED_TRACK) {
    assert.ok(!/[—–]/.test(t.body), `post ${t.position}: travessão`);
    assert.ok(!/anivers/i.test(t.body), `post ${t.position}: aniversário`);
    assert.ok(!/R\$/.test(t.body), `post ${t.position}: preço`);
    assert.ok(!/\d{4,}/.test(t.body.replace(/https:\/\/\S+/g, "")), `post ${t.position}: telefone ou valor`);
    // Exceção pedida pelo dono: o cupom de 60% (post 3) vale nas duas, sem preço nem meia-entrada.
    if (t.position !== 3) assert.ok(!(/playground/i.test(t.body) && /circuito/i.test(t.body)), `post ${t.position}: Playground e Circuito juntos`);
    assert.ok(t.body.length <= 1000, `post ${t.position}: longo demais`);
  }
});

test("enquetes da trilha passam na mesma validação do gestor", () => {
  for (const t of SUGGESTED_TRACK.filter((t) => t.options)) {
    assert.equal(normalizePollOptions(t.options ?? []).ok, true, `post ${t.position}`);
  }
});

test("migration: o calendário geral ignora a trilha e a trilha anda um post por vez", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261221020000_family_broadcasts_trilha.sql", import.meta.url), "utf8");
  assert.match(sql, /scheduled_for <= now\(\) and track_position is null/);
  assert.match(sql, /create function publish_due_family_track\(\)/);
  assert.match(sql, /pg_try_advisory_xact_lock/);
  assert.match(sql, /v_post := null;/);
  assert.match(sql, /grant execute on function publish_due_family_track\(\) to service_role;/);
});

test("cupom de 60%: só o post 3 ganha o botão, e só post do mural (com broadcast)", () => {
  const withButton = SUGGESTED_TRACK.filter((t) => isFamilyCouponPost({ body: t.body, broadcastId: "b" })).map((t) => t.position);
  assert.deepEqual(withButton, [3]);
  assert.match(SUGGESTED_TRACK[2].body, /Pegar meu cupom/);
  assert.match(SUGGESTED_TRACK[2].body, /15 dias/);
  assert.equal(isFamilyCouponPost({ body: SUGGESTED_TRACK[2].body, broadcastId: null }), false);
  assert.equal(isFamilyCouponPost({ body: null, broadcastId: "b" }), false);
});

test("supervisão: mesmas policies do gestor no mural e no placar", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261221030000_family_broadcasts_supervisor.sql", import.meta.url), "utf8");
  assert.equal(sql.match(/app_current_role\(\) in \('gestor', 'supervisor'\)/g)?.length, 6);
});
