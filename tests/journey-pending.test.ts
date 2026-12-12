import { test } from "node:test";
import assert from "node:assert/strict";
import { buildJourneyPending, stageOfJourney, type PendingCandidate } from "../lib/journey-pending-pure.ts";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const cand = (stage: PendingCandidate["stage"], days: number, id = stage): PendingCandidate => ({
  id, patientId: "p", patientName: "Ana", stage, since: ago(days),
});

test("só vira pendência depois do mínimo da etapa", () => {
  assert.equal(buildJourneyPending([cand("autorizacao", 2)], NOW).length, 0);
  assert.equal(buildJourneyPending([cand("autorizacao", 3)], NOW).length, 1);
  assert.equal(buildJourneyPending([cand("criar_pts", 49)], NOW).length, 0);
});

test("ordena por etapa da jornada e, dentro dela, o mais parado primeiro", () => {
  const out = buildJourneyPending(
    [cand("evolucao", 5), cand("autorizacao", 4, "a"), cand("autorizacao", 9, "b"), cand("relatorio_anamnese", 3)],
    NOW,
  );
  assert.deepEqual(out.map((i) => i.id), ["b", "a", "relatorio_anamnese", "evolucao"]);
});

test("responsável vem da etapa; devolutiva só atrasa após 60 dias", () => {
  const [anamnese] = buildJourneyPending([cand("relatorio_anamnese", 4)], NOW);
  assert.equal(anamnese.owner, "Terapeuta avaliador");
  const [old, recent] = buildJourneyPending([cand("reuniao_devolutiva", 50), cand("reuniao_devolutiva", 70, "y")], NOW);
  assert.equal(old.late, true); // 70 dias, mais parado primeiro
  assert.equal(recent.late, false); // 50 dias: ainda dentro do prazo
});

test("etapas sem cobrança ficam fora", () => {
  assert.equal(stageOfJourney("ativo"), null);
  assert.equal(stageOfJourney("aguardando_sessao"), null);
  assert.equal(stageOfJourney("aguardando_envio_guia"), "autorizacao");
});
