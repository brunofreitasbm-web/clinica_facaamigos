// tests/phone-digits-sql.test.ts
//
// A busca do login da família usa guardians.phone_digits / profiles.phone_digits (colunas geradas por
// family_phone_digits, migration 20261128120000). Esta suíte garante que a regra em SQL não se afasta
// de normalizeDigits (lib/family-otp-pure.ts) e que o login não volta a varrer a tabela inteira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeDigits } from "../lib/family-otp-pure.ts";

const pgTap = readFileSync(new URL("../supabase/tests/031_phone_digits_test.sql", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261128120000_phone_digits_lookup.sql", import.meta.url), "utf8");
const otp = readFileSync(new URL("../app/login/otp-actions.ts", import.meta.url), "utf8");

/** Casos `select is(family_phone_digits('entrada'), 'esperado'|null, ...)` do teste pgTAP. */
function sqlCases(): { input: string; expected: string | null }[] {
  const re = /is\(family_phone_digits\((null|'(?:[^']|'')*')\),\s*(null|'(?:[^']|'')*'),/g;
  const unq = (v: string) => (v === "null" ? null : v.slice(1, -1).replace(/''/g, "'"));
  return [...pgTap.matchAll(re)].map((m) => ({ input: unq(m[1]) ?? "", expected: unq(m[2]) }));
}

test("pgTAP: os casos em SQL têm o mesmo resultado de normalizeDigits (vazio vira null)", () => {
  const cases = sqlCases();
  assert.ok(cases.length >= 10, "o teste SQL perdeu casos");
  for (const { input, expected } of cases) {
    assert.equal(normalizeDigits(input) || null, expected, `entrada ${JSON.stringify(input)}`);
  }
});

test("normalizeDigits: bordas do DDI 55 que a função SQL espelha", () => {
  assert.equal(normalizeDigits("5511999998888"), "11999998888"); // 13 dígitos
  assert.equal(normalizeDigits("551133334444"), "1133334444"); // 12 dígitos
  assert.equal(normalizeDigits("55999998888"), "55999998888"); // 11 dígitos: DDD 55, não é DDI
  assert.equal(normalizeDigits("5533334444"), "5533334444"); // 10 dígitos: idem
  assert.equal(normalizeDigits("5555999998888"), "55999998888"); // DDI + DDD 55
  assert.equal(normalizeDigits("sem numero"), "");
  assert.equal(normalizeDigits(null as unknown as string), "");
});

test("migration: a função SQL usa a mesma regra (só 0-9, DDI 55 com 12 ou 13 dígitos, vazio vira null)", () => {
  assert.match(migration, /regexp_replace\(coalesce\(p_phone, ''\), '\[\^0-9\]', '', 'g'\)/);
  assert.match(migration, /like '55%' and length\(d\) in \(12, 13\)/);
  assert.match(migration, /substr\(d, 3\)/);
  assert.match(migration, /nullif\(/);
  assert.match(migration, /immutable/);
});

test("migration: colunas geradas e índices, idempotente", () => {
  assert.match(migration, /alter table guardians\s+add column if not exists phone_digits text\s+generated always as \(family_phone_digits\(phone\)\) stored/);
  assert.match(migration, /alter table profiles\s+add column if not exists phone_digits text\s+generated always as \(family_phone_digits\(phone\)\) stored/);
  assert.match(migration, /create index if not exists idx_guardians_phone_digits\s+on guardians \(phone_digits\)/);
  assert.match(migration, /create index if not exists idx_profiles_responsavel_phone_digits\s+on profiles \(phone_digits\)\s+where role = 'responsavel'/);
  assert.doesNotMatch(migration, /\bdrop\b|\bdelete\b|\btruncate\b/i);
});

/** Trechos do arquivo que começam em cada `.from("<tabela>")`, até o próximo `.from(`. */
function queriesOn(table: string): string[] {
  return otp.split(`.from("${table}")`).slice(1).map((c) => c.split(".from(")[0]);
}

test("login da família: busca por phone_digits, sem varrer guardians/profiles", () => {
  assert.doesNotMatch(otp, /normalizeDigits\((g|p)\.phone\)/);
  assert.doesNotMatch(otp, /\((guardians|profiles) \?\? \[\]\)\.find\(/);
  assert.equal([...otp.matchAll(/\.eq\("phone_digits", digits\)/g)].length, 3); // pedir código (guardian, profile) + verificar
  for (const table of ["guardians", "profiles"]) {
    for (const q of queriesOn(table)) {
      // toda consulta é por telefone, por id, ou uma escrita (update/insert)
      assert.match(q.slice(0, 260), /phone_digits|\.eq\("id"|\.update\(|\.insert\(/, `consulta sem filtro em ${table}: ${q.slice(0, 120)}`);
    }
  }
});

test("login da família: vários responsáveis com o mesmo telefone caem sempre no mesmo cadastro", () => {
  const q = queriesOn("guardians").find((c) => c.includes('.eq("phone_digits"') && c.includes(".order("));
  assert.ok(q, "consulta do verifyFamilyOtp não encontrada");
  assert.match(q, /\.order\("profile_id", \{ ascending: false, nullsFirst: false \}\)\s*\.order\("id", \{ ascending: true \}\)\s*\.limit\(1\)/);
  // guardians não tem created_at: ordenar por ele quebraria a consulta
  assert.doesNotMatch(q, /created_at/);
});
