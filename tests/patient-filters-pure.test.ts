import { test } from "node:test";
import assert from "node:assert/strict";
import {
  collectInsurerOptions,
  computeAgeYears,
  genderLabel,
  matchesAgeBucket,
  matchesGenderFilter,
  matchesInsurerFilter,
} from "../lib/patient-filters-pure.ts";

const REF = new Date("2026-12-07T12:00:00Z");

test("computeAgeYears calcula idade considerando se já fez aniversário no ano", () => {
  assert.equal(computeAgeYears("2020-12-07", REF), 6);
  assert.equal(computeAgeYears("2020-12-08", REF), 5);
  assert.equal(computeAgeYears("2026-01-01", REF), 0);
  assert.equal(computeAgeYears(null, REF), null);
  assert.equal(computeAgeYears("invalido", REF), null);
});

test("matchesAgeBucket classifica corretamente todas as faixas etárias", () => {
  assert.equal(matchesAgeBucket("2023-12-07", "0-3", REF), true);
  assert.equal(matchesAgeBucket("2022-12-07", "0-3", REF), false);
  assert.equal(matchesAgeBucket("2022-12-07", "4-6", REF), true);
  assert.equal(matchesAgeBucket("2018-05-01", "7-11", REF), true);
  assert.equal(matchesAgeBucket("2012-05-01", "12-17", REF), true);
  assert.equal(matchesAgeBucket("2008-12-07", "18+", REF), true);
  assert.equal(matchesAgeBucket(null, "0-3", REF), false);
  assert.equal(matchesAgeBucket(null, "", REF), true);
});

test("matchesGenderFilter e genderLabel cobrem F, M, outro e não informado", () => {
  assert.equal(matchesGenderFilter("F", "F"), true);
  assert.equal(matchesGenderFilter("M", "M"), true);
  assert.equal(matchesGenderFilter("outro", "outro"), true);
  assert.equal(matchesGenderFilter(null, "nao_informado"), true);
  assert.equal(matchesGenderFilter("F", "M"), false);
  assert.equal(matchesGenderFilter(null, ""), true);

  assert.equal(genderLabel("F"), "Feminino");
  assert.equal(genderLabel("M"), "Masculino");
  assert.equal(genderLabel("outro"), "Outro");
  assert.equal(genderLabel(null), "—");
});

test("matchesInsurerFilter e collectInsurerOptions deduplicam e ordenam planos", () => {
  assert.deepEqual(collectInsurerOptions(["Unimed", "Particular", "unimed", "Bradesco", null, ""]), [
    "Bradesco",
    "Particular",
    "Unimed",
  ]);
  assert.equal(matchesInsurerFilter("Unimed", "unimed"), true);
  assert.equal(matchesInsurerFilter("Particular", "Unimed"), false);
  assert.equal(matchesInsurerFilter("Particular", ""), true);
});
