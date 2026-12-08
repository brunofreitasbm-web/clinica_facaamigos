// Contas do relatório psicológico (lib/playground/report-pure.ts), conferidas
// contra o exemplo do modelo validado pela psicóloga (36 de 170 no Nível 1).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  compareMilestones,
  domainResults,
  suggestReferrals,
  totals,
  type Milestone,
} from "../lib/playground/report-pure.ts";

const level1 = (domain: string, points: number): Milestone[] =>
  [0, 1, 2, 3, 4].map((i) => ({
    domain,
    level: 1,
    milestone: i + 1,
    score: Math.max(0, Math.min(2, points * 2 - i * 2)) as 0 | 1 | 2,
  }));

const validated = [
  ...level1("Mando", 4.5),
  ...level1("Tato", 3),
  ...level1("Resposta de ouvinte", 4.5),
  ...level1("Ecoico", 4),
  ...level1("Vocalização espontânea", 2.5),
  ...level1("Percepção visual e pareamento", 5),
  ...level1("Brincar independente", 5),
  ...level1("Comportamento social e brincar social", 2.5),
  ...level1("Imitação motora", 5),
];

test("pontos, máximos e nível de trabalho batem com o modelo validado", () => {
  const t = totals(domainResults(validated));
  assert.equal(t.points, 36);
  assert.deepEqual([t.levels[1].max, t.levels[2].max, t.levels[3].max], [45, 60, 65]);
  assert.equal(t.levels[2].points, null);
  assert.equal(t.workingLevel, 1);
  assert.equal(t.evaluatedDomains, 9);
});

test("classificação por faixa", () => {
  assert.deepEqual(
    [4.5, 4, 3, 2, 1.5, 0, null].map(classify),
    ["consolidado", "avançado", "intermediário, em aquisição", "intermediário, em aquisição", "inicial, emergente", "não demonstrado", "não avaliado"],
  );
});

test("próximo marco e encaminhamentos", () => {
  const results = domainResults(validated);
  assert.equal(results.find((r) => r.text.key === "Tato")?.nextMilestone, 4);
  assert.equal(results.find((r) => r.text.key === "Mando")?.nextMilestone, 5);
  assert.deepEqual(
    suggestReferrals(results).map((r) => r.name),
    ["Terapia ABA", "Psicologia", "Fonoaudiologia", "Musicoterapia", "Treino de Habilidades Sociais"],
  );
});

test("comparação entre avaliações", () => {
  const m = (milestone: number, score: 0 | 1 | 2): Milestone => ({ domain: "Mando", level: 1, milestone, score });
  assert.deepEqual(compareMilestones([m(1, 1), m(2, 0), m(3, 2), m(4, 2)], [m(1, 2), m(2, 1), m(3, 2), m(4, 1), m(5, 0)]), {
    gained: 1,
    advanced: 1,
    kept: 1,
    regressed: 1,
    newlyEvaluated: 1,
  });
});
