// Preparo do rascunho do relatório (lib/playground/report-draft-pure.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describeSessions,
  formatCrp,
  parseReportAi,
  redactNames,
  replacePlaygroundMention,
  reportSufficiency,
  toMilestone,
} from "../lib/playground/report-draft-pure.ts";

test("código do item vira nível e marco; LRFFC tem um nome só", () => {
  assert.deepEqual(toMilestone("Resposta de ouvinte por função/característica/classe (LRFFC)", "N2-LRF-03", 1), {
    domain: "LRFFC",
    level: 2,
    milestone: 8,
    score: 1,
  });
  assert.equal(toMilestone("Mando", "X-1", 1), null);
});

test("suficiência, CRP, nomes e a palavra Playground", () => {
  assert.ok(reportSufficiency(0, 40));
  assert.ok(reportSufficiency(2, 9));
  assert.equal(reportSufficiency(1, 10), null);
  assert.equal(formatCrp("CRP 1004727"), "CRP 10/04727");
  assert.equal(
    redactNames("A mãe Joana Araújo disse que Miguel dorme.", ["Joana Araújo"]),
    "A mãe [nome] [nome] disse que Miguel dorme.",
  );
  assert.ok(!/play ?ground/i.test(replacePlaygroundMention("Chegou ao FaçaAmigos Playground Inclusivo e ao playground.")));
});

test("resposta da IA", () => {
  assert.equal(parseReportAi("não é json"), null);
  assert.equal(parseReportAi("{}"), null);
  const ai = parseReportAi('{"demanda":"Fala pouco.","detalhes":{"Mando":"Pede.","Tato":3}}');
  assert.equal(ai?.details.Mando, "Pede.");
  assert.equal(ai?.details.Tato, "");
  assert.equal(ai?.family.done, "");
});

test("item 4: sessões de 2 horas com os dias, no fuso da clínica", () => {
  const s = describeSessions(["2026-11-03T13:00:00Z", "2026-11-11T01:00:00Z"], "Parque Shopping");
  assert.equal(s.count, "2 sessões de 2 horas");
  assert.match(s.sentence, /ambiente naturalístico.*nos dias 03\/11\/2026 \(terça-feira\) e 10\/11\/2026 \(terça-feira\)\./);
});
