// tests/playground-assessment-index.test.ts
//
// Lista "Avaliação playground" do Prontuário: uma linha por série liberada ou
// concluída, com progresso das visitas, avaliadores e busca por nome; e a
// regra de quem pode ver (gestor, supervisor, terapeuta avaliador).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPlaygroundAssessmentIndex,
  filterAssessmentIndex,
  type IndexEntryInput,
  type IndexSeriesInput,
  type IndexVisitInput,
} from "../lib/playground/assessment-index-pure.ts";
import { canViewPlaygroundAssessmentsByProfile } from "../lib/playground/assessment-access-pure.ts";

const series = (o: Partial<IndexSeriesInput> & { id: string }): IndexSeriesInput => ({
  patientId: `p-${o.id}`,
  patientName: "Maria Clara",
  status: "liberada",
  totalVisits: 5,
  locationName: "Parque",
  concludedAt: null,
  ...o,
});
const visit = (o: Partial<IndexVisitInput> & { id: string; seriesId: string }): IndexVisitInput => ({
  visitNo: 1,
  scheduledStart: "2026-11-10T17:00:00.000Z",
  cancelledAt: null,
  ...o,
});
const entry = (o: Partial<IndexEntryInput> & { seriesId: string; visitId: string }): IndexEntryInput => ({
  authorName: "Ana",
  savedAt: "2026-11-10T19:00:00.000Z",
  ...o,
});

test("progresso: conta visitas com check-in no PDV ou preenchimento e ignora canceladas", () => {
  const rows = buildPlaygroundAssessmentIndex({
    series: [series({ id: "s1" })],
    visits: [
      visit({ id: "v1", seriesId: "s1", visitNo: 1 }),
      visit({ id: "v2", seriesId: "s1", visitNo: 2, scheduledStart: "2026-11-12T17:00:00.000Z" }),
      visit({ id: "v3", seriesId: "s1", visitNo: 3, cancelledAt: "2026-11-13T10:00:00.000Z", arrivedAt: "2026-11-13T10:05:00.000Z" }),
      visit({ id: "v4", seriesId: "s1", visitNo: 4, scheduledStart: "2026-11-14T17:00:00.000Z", arrivedAt: "2026-11-14T17:05:00.000Z" }),
    ],
    entries: [entry({ seriesId: "s1", visitId: "v1" }), entry({ seriesId: "s1", visitId: "v1" })],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].visitsDone, 2);
  assert.equal(rows[0].totalVisits, 5);
  assert.equal(rows[0].lastVisitAt, "2026-11-14T17:00:00.000Z");
});

test("avaliadores: nomes únicos em ordem alfabética", () => {
  const rows = buildPlaygroundAssessmentIndex({
    series: [series({ id: "s1" })],
    visits: [visit({ id: "v1", seriesId: "s1" })],
    entries: [
      entry({ seriesId: "s1", visitId: "v1", authorName: "Zélia" }),
      entry({ seriesId: "s1", visitId: "v1", authorName: "Ana" }),
      entry({ seriesId: "s1", visitId: "v1", authorName: "Zélia" }),
    ],
  });
  assert.deepEqual(rows[0].evaluators, ["Ana", "Zélia"]);
});

test("ordem: em andamento primeiro (última atividade mais recente), concluídas depois", () => {
  const rows = buildPlaygroundAssessmentIndex({
    series: [
      series({ id: "done", status: "concluida", concludedAt: "2026-11-30T12:00:00.000Z", patientName: "Concluída" }),
      series({ id: "old", patientName: "Antiga" }),
      series({ id: "new", patientName: "Recente" }),
    ],
    visits: [
      visit({ id: "v-old", seriesId: "old", scheduledStart: "2026-11-01T17:00:00.000Z" }),
      visit({ id: "v-new", seriesId: "new", scheduledStart: "2026-11-20T17:00:00.000Z" }),
    ],
    entries: [],
  });
  assert.deepEqual(
    rows.map((r) => r.patientName),
    ["Recente", "Antiga", "Concluída"],
  );
  assert.equal(rows[2].statusLabel, "Concluída");
  assert.equal(rows[0].statusLabel, "Em andamento");
});

test("séries em rascunho ou canceladas não entram", () => {
  const rows = buildPlaygroundAssessmentIndex({
    series: [
      series({ id: "a", status: "rascunho" as never }),
      series({ id: "b", status: "cancelada" as never }),
      series({ id: "c" }),
    ],
    visits: [],
    entries: [],
  });
  assert.deepEqual(rows.map((r) => r.seriesId), ["c"]);
});

test("busca por nome da criança ou do responsável ignora acento e caixa; vazio devolve tudo", () => {
  const rows = buildPlaygroundAssessmentIndex({
    series: [
      series({ id: "1", patientName: "João Pedro", guardianName: "Márcia Oliveira", birthDate: "2020-05-14" }),
      series({ id: "2", patientName: "Maria Clara", guardianName: "Carlos Souza", birthDate: "2019-11-02" }),
    ],
    visits: [],
    entries: [],
  });
  assert.deepEqual(filterAssessmentIndex(rows, "JOAO").map((r) => r.seriesId), ["1"]);
  assert.deepEqual(filterAssessmentIndex(rows, "marcia").map((r) => r.seriesId), ["1"]);
  assert.equal(rows.find((r) => r.seriesId === "1")?.birthDate, "2020-05-14");
  assert.equal(filterAssessmentIndex(rows, "  ").length, 2);
  assert.equal(filterAssessmentIndex(rows, "zzz").length, 0);
});

test("acesso: gestor e supervisor sempre; terapeuta só se avaliador; demais não", () => {
  assert.equal(canViewPlaygroundAssessmentsByProfile({ role: "gestor", is_evaluator: false }), true);
  assert.equal(canViewPlaygroundAssessmentsByProfile({ role: "supervisor", is_evaluator: false }), true);
  assert.equal(canViewPlaygroundAssessmentsByProfile({ role: "terapeuta", is_evaluator: true }), true);
  assert.equal(canViewPlaygroundAssessmentsByProfile({ role: "terapeuta", is_evaluator: false }), false);
  assert.equal(canViewPlaygroundAssessmentsByProfile({ role: "recepcao", is_evaluator: true }), false);
  assert.equal(canViewPlaygroundAssessmentsByProfile(null), false);
});
