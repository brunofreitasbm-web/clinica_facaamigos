import { test } from "node:test";
import assert from "node:assert/strict";
import { meusProgressosTemplate, MEUS_PROGRESSOS_AREAS, MEUS_PROGRESSOS_AUTHORS } from "../lib/protocol-templates/meus_progressos.ts";
import { MEUS_PROGRESSOS_TEACHING_TIPS } from "../lib/protocol-templates/meus_progressos_tips.ts";
import { PROTOCOL_CATALOG } from "../lib/protocol-catalog.ts";
import { getProtocolScale } from "../lib/protocol-assessments.ts";
import {
  buildReinforcerHierarchies,
  classifyReinforcerMagnitude,
  computeReinforcerTotal,
  normalizeReinforcerItems,
} from "../lib/reinforcer-assessments.ts";
import {
  chooseActivePlaygroundProtocol,
  isValidPlaygroundLevel,
  playgroundLevelFilter,
} from "../lib/playground/protocol.ts";

test("Meus Progressos: 5 áreas, 20 subáreas, 200 itens únicos e escala A/B/C + NV", () => {
  assert.equal(meusProgressosTemplate.name, "meus_progressos");
  assert.equal(MEUS_PROGRESSOS_AREAS.length, 5);
  assert.equal(meusProgressosTemplate.domains.length, 20);

  const areas = new Set(meusProgressosTemplate.domains.map((d) => d.level));
  assert.equal(areas.size, 5);
  for (const area of MEUS_PROGRESSOS_AREAS) {
    assert.ok(areas.has(area), `Área ausente: ${area}`);
  }

  const codes = new Set<string>();
  let totalItems = 0;
  for (const d of meusProgressosTemplate.domains) {
    assert.equal(d.items.length, 10, `Subárea ${d.domain} deve ter exatamente 10 passos`);
    for (const item of d.items) {
      assert.ok(item.code.trim().length > 0);
      assert.ok(item.description.trim().length > 0);
      assert.ok(!codes.has(item.code), `Código duplicado: ${item.code}`);
      codes.add(item.code);
      totalItems++;
    }
  }
  assert.equal(totalItems, 200);

  const scale = getProtocolScale(meusProgressosTemplate.scale);
  assert.equal(scale.min, 0);
  assert.equal(scale.max, 2);
  assert.deepEqual(scale.labels, { 0: "A", 1: "B", 2: "C" });
  assert.equal(scale.notVerifiedLabel, "NV");
  assert.ok(scale.legend && Object.keys(scale.legend).length === 4);

  assert.ok(PROTOCOL_CATALOG.some((p) => p.name === "meus_progressos"));
});

test("Meus Progressos: todas as 20 subáreas possuem dicas de programas de ensino", () => {
  for (const d of meusProgressosTemplate.domains) {
    const guide = MEUS_PROGRESSOS_TEACHING_TIPS[d.domain];
    assert.ok(guide, `Faltam dicas de ensino para subárea: ${d.domain}`);
    assert.ok(guide.exercises.length >= 1, `Subárea ${d.domain} precisa ter ao menos 1 exercício`);
    for (const ex of guide.exercises) {
      assert.ok(ex.basic.length > 0 && ex.intermediate.length > 0 && ex.advanced.length > 0);
    }
  }
});

test("Meus Progressos: mantém autoria completa para validação do instrumento", () => {
  const expectedAuthors = [
    "Fábio Coelho da Conceição",
    "Márcia Elisia Coelho da Conceição",
    "Anderson Antonio da Silva",
  ];
  for (const author of expectedAuthors) {
    assert.ok(MEUS_PROGRESSOS_AUTHORS.includes(author), `Autor ausente em MEUS_PROGRESSOS_AUTHORS: ${author}`);
    assert.ok(
      meusProgressosTemplate.attribution?.includes(author),
      `Autor ausente em attribution: ${author}`,
    );
  }
});

test("Checklist de Reforçadores: pontuação (-1 a +2), magnitude e hierarquias", () => {
  assert.equal(computeReinforcerTotal(["rejeitou"]), -1);
  assert.equal(computeReinforcerTotal(["nao_reagiu"]), 0);
  assert.equal(computeReinforcerTotal(["alegria_prazer", "desagrado_retirado", "tentou_fora_alcance"]), 5);
  assert.equal(
    computeReinforcerTotal(["rejeitou", "alegria_prazer", "desagrado_retirado", "tentou_fora_alcance"]),
    4,
  );

  assert.equal(classifyReinforcerMagnitude(-1), "Não será reforçador (aversivo)");
  assert.equal(classifyReinforcerMagnitude(0), "Sem interesse");
  assert.equal(classifyReinforcerMagnitude(1), "Baixa magnitude");
  assert.equal(classifyReinforcerMagnitude(4), "Boa magnitude");
  assert.equal(classifyReinforcerMagnitude(5), "Alta magnitude");

  const items = normalizeReinforcerItems([
    { id: "1", name: "Carrinho", reactions: ["rejeitou"] },
    { id: "2", name: "Boneco", reactions: ["alegria_prazer"] },
    { id: "3", name: "Jogo de memória", reactions: ["alegria_prazer", "desagrado_retirado", "tentou_fora_alcance"] },
    { id: "4", name: "Livro", reactions: ["pegou_30cm", "alegria_prazer", "desagrado_retirado"] },
  ]);

  const { reinforcers, aversives } = buildReinforcerHierarchies(items);
  assert.deepEqual(
    reinforcers.map((r) => r.name),
    ["Jogo de memória", "Livro", "Boneco"],
  );
  assert.deepEqual(
    aversives.map((a) => a.name),
    ["Carrinho"],
  );
});

test("Playground: usa VB-MAPP enquanto ativo e troca para Meus Progressos ao desativar VB-MAPP", () => {
  const bothActive = chooseActivePlaygroundProtocol([
    { id: "p-vb", name: "vbmapp", active: true, scale: null },
    { id: "p-mp", name: "meus_progressos", active: true, scale: meusProgressosTemplate.scale },
  ]);
  assert.equal(bothActive?.name, "vbmapp");
  assert.equal(bothActive?.defaultLevel, 1);
  assert.equal(isValidPlaygroundLevel("vbmapp", 1), true);
  assert.equal(isValidPlaygroundLevel("vbmapp", 0), false);

  const vbDeactivated = chooseActivePlaygroundProtocol([
    { id: "p-vb", name: "vbmapp", active: false, scale: null },
    { id: "p-mp", name: "meus_progressos", active: true, scale: meusProgressosTemplate.scale },
  ]);
  assert.equal(vbDeactivated?.name, "meus_progressos");
  assert.equal(vbDeactivated?.defaultLevel, 0);
  assert.equal(vbDeactivated?.levelOptions.length, 6);
  assert.equal(isValidPlaygroundLevel("meus_progressos", 0), true);
  assert.equal(isValidPlaygroundLevel("meus_progressos", 5), true);
  assert.equal(isValidPlaygroundLevel("meus_progressos", 6), false);

  assert.deepEqual(playgroundLevelFilter("meus_progressos", 0), { kind: "all" });
  assert.deepEqual(playgroundLevelFilter("meus_progressos", 1), { kind: "eq", value: "Habilidades Comunicativas" });
  assert.deepEqual(playgroundLevelFilter("vbmapp", 2), { kind: "like", value: "Nível 2%" });

  const noneActive = chooseActivePlaygroundProtocol([
    { id: "p-vb", name: "vbmapp", active: false, scale: null },
    { id: "p-mp", name: "meus_progressos", active: false, scale: meusProgressosTemplate.scale },
  ]);
  assert.equal(noneActive, null);
});
