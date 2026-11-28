// tests/direct-patient-queue-pure.test.ts
//
// "Novo paciente" (cadastro direto da recepção): quem espera a guia do plano vira item de paciente na
// Fila de entrada; particular e quem já anda por outro caminho ficam de fora. Regra pura, sem banco.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PLAN_UNDEFINED_LABEL,
  pickDirectPatientsAwaitingPlan,
  type DirectPatientExclusions,
  type DirectPatientRow,
} from "../lib/direct-patient-queue-pure.ts";
import { buildPatientFilaItem, findFilaItem } from "../lib/fila/fila-model-pure.ts";
import { parsePlanChoice } from "../lib/plan-choice-pure.ts";

const none: DirectPatientExclusions = {
  withActiveAuthorization: new Set(),
  withEvaluationScheduled: new Set(),
  withOpenDraft: new Set(),
};

const row = (over: Partial<DirectPatientRow> = {}): DirectPatientRow => ({
  id: "p1",
  full_name: "Gabriel Silva",
  created_at: "2026-11-10T10:00:00Z",
  evaluated_at: null,
  first_session_at: null,
  guardians: [{ full_name: "Maria Silva", phone: "11999999999" }],
  patient_insurance: [],
  ...over,
});

test("sem plano informado: entra como 'A definir'", () => {
  const [item] = pickDirectPatientsAwaitingPlan([row()], none);
  assert.equal(item.planLabel, PLAN_UNDEFINED_LABEL);
  assert.equal(item.planKnown, false);
  assert.equal(item.guardianName, "Maria Silva");
});

test("com convênio: entra com o nome do convênio", () => {
  const [item] = pickDirectPatientsAwaitingPlan([row({ patient_insurance: [{ is_private: false, insurer_name: "Unimed" }] })], none);
  assert.equal(item.planLabel, "Unimed");
  assert.equal(item.planKnown, true);
});

test("particular não entra: vai direto para a Agenda de 1ª avaliação", () => {
  const out = pickDirectPatientsAwaitingPlan([row({ patient_insurance: [{ is_private: true, insurer_name: null }] })], none);
  assert.deepEqual(out, []);
});

test("quem já anda por outro caminho não duplica na Fila", () => {
  const ids = (key: keyof DirectPatientExclusions) => ({ ...none, [key]: new Set(["p1"]) });
  assert.deepEqual(pickDirectPatientsAwaitingPlan([row()], ids("withActiveAuthorization")), []);
  assert.deepEqual(pickDirectPatientsAwaitingPlan([row()], ids("withEvaluationScheduled")), []);
  assert.deepEqual(pickDirectPatientsAwaitingPlan([row()], ids("withOpenDraft")), []);
});

test("já avaliado ou em sessão não entra", () => {
  assert.deepEqual(pickDirectPatientsAwaitingPlan([row({ evaluated_at: "2026-11-01T10:00:00Z" })], none), []);
  assert.deepEqual(pickDirectPatientsAwaitingPlan([row({ first_session_at: "2026-11-02T10:00:00Z" })], none), []);
});

test("mais antigo primeiro", () => {
  const out = pickDirectPatientsAwaitingPlan(
    [row({ id: "novo", created_at: "2026-11-10T12:00:00Z" }), row({ id: "velho", created_at: "2026-11-01T12:00:00Z" })],
    none,
  );
  assert.deepEqual(
    out.map((p) => p.patientId),
    ["velho", "novo"],
  );
});

const srcOf = (planKnown: boolean) => ({
  id: "paciente-plano-p1",
  patientId: "p1",
  patientName: "Gabriel Silva",
  createdAt: "2026-11-10T10:00:00Z",
  guardianName: "Maria Silva",
  guardianPhone: "11999999999",
  planLabel: planKnown ? "Unimed" : PLAN_UNDEFINED_LABEL,
  planKnown,
  assignedToId: null,
  assignedToName: null,
  overdue: false,
  postponed: false,
});

test("item de paciente: sempre em 'Agir agora', sem rascunho", () => {
  const item = buildPatientFilaItem(srcOf(true));
  assert.equal(item.kind, "patient");
  assert.equal(item.group, "agir");
  assert.equal(item.draftId, "");
  assert.equal(item.patientId, "p1");
  assert.equal(item.step.kind, "patient_register_guide");
  assert.equal(item.step.primaryLabel, "Lançar guia autorizada");
});

test("item de paciente sem plano: primeiro passo é definir o plano", () => {
  const item = buildPatientFilaItem(srcOf(false));
  assert.equal(item.step.kind, "patient_define_plan");
  assert.equal(item.plan, PLAN_UNDEFINED_LABEL);
});

test("?item= acha o paciente pelo id do item e nunca por rascunho vazio", () => {
  const item = buildPatientFilaItem(srcOf(true));
  assert.equal(findFilaItem([item], "paciente-plano-p1")?.id, item.id);
  assert.equal(findFilaItem([item], ""), null);
});

test("escolha de plano: convênio, particular, a definir; valor estranho é recusado", () => {
  const uuid = "123e4567-e89b-12d3-a456-426614174000";
  assert.deepEqual(parsePlanChoice(uuid), { kind: "insurer", insurerId: uuid });
  assert.deepEqual(parsePlanChoice("particular"), { kind: "particular" });
  assert.deepEqual(parsePlanChoice("a_definir"), { kind: "undefined" });
  assert.deepEqual(parsePlanChoice(undefined), { kind: "undefined" });
  assert.equal(parsePlanChoice("qualquer-coisa"), null);
});
