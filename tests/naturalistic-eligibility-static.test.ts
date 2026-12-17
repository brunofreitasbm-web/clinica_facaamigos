// Deliberação de 17/12/2026: na anamnese o terapeuta avaliador marca se a avaliação em
// ambiente naturalístico é cabível. Sem essa marcação a criança não aparece para a
// Supervisão agendar, e o servidor recusa o agendamento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261217200000_naturalistic_eligibility.sql", "utf8");
const action = readFileSync("app/terapeuta/naturalistic-eligibility-actions.ts", "utf8");
const anamnese = readFileSync("app/terapeuta/paciente/[patientId]/anamnese/page.tsx", "utf8");
const page = readFileSync("app/supervisao/playground/page.tsx", "utf8");
const actions = readFileSync("app/supervisao/playground/actions.ts", "utf8");

test("a migration guarda quem marcou e quando, sem mexer em registros existentes", () => {
  assert.match(migration, /add column if not exists naturalistic_eligible_at timestamptz/);
  assert.match(migration, /add column if not exists naturalistic_eligible_by uuid references profiles\(id\)/);
  assert.doesNotMatch(migration, /\bupdate\s+patients\b/i);
});

test("só o terapeuta avaliador marca, e uma marcação feita não é sobrescrita", () => {
  assert.match(action, /profile\?\.role !== "terapeuta" \|\| !\(await canConductFirstAssessment\(/);
  assert.match(action, /naturalistic_eligible_by: user\.id/);
  assert.match(action, /\.is\("naturalistic_eligible_at", null\)/);
});

test("a tela da anamnese do avaliador mostra a opção de cabimento", () => {
  assert.match(anamnese, /<NaturalisticEligibilityButton /);
});

const rule = readFileSync("lib/playground/naturalistic-eligibility.ts", "utf8");

test("a lista da Supervisão só traz crianças liberadas (marcadas ou de antes da regra)", () => {
  assert.match(page, /loadSchedulablePatientIds\(supabase\)/);
  assert.match(page, /\.filter\(\(p\) => schedulable\.has\(p\.id\)\)/);
});

test("quem já tinha passado pela avaliação antes da regra continua agendável", () => {
  assert.match(rule, /NATURALISTIC_RULE_CUTOFF = "2026-12-18T03:00:00.000Z"/);
  assert.match(rule, /\.not\("naturalistic_eligible_at", "is", null\)/);
  assert.match(rule, /from\("anamneses"\)[\s\S]*lt\("conducted_at", NATURALISTIC_RULE_CUTOFF\)/);
  assert.match(rule, /from\("appointments"\)[\s\S]*eq\("is_evaluation", true\)[\s\S]*lt\("starts_at", NATURALISTIC_RULE_CUTOFF\)/);
  assert.match(rule, /from\("playground_series"\)[\s\S]*lt\("created_at", NATURALISTIC_RULE_CUTOFF\)/);
});

test("o servidor recusa agendar criança não liberada", () => {
  const create = actions.slice(actions.indexOf("export async function createSeries"));
  const guard = create.indexOf("loadSchedulablePatientIds(supabase, input.patientId)");
  assert.ok(guard > 0 && guard < create.indexOf('.from("playground_series")'));
});

test("na anamnese, a coluna nova não derruba o OK das avaliações", () => {
  assert.match(anamnese, /select\("evaluations_completed_at"\)/);
});
