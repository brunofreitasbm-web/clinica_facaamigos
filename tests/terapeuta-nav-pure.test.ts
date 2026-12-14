// Navegação do terapeuta: mesmos destinos, mesmo item ativo, mesma regra de visibilidade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { terapeutaNavItems, terapeutaActiveKey, hideTerapeutaNav } from "../lib/terapeuta-nav.ts";

test("destinos do terapeuta continuam os mesmos; PTS só para quem pode criar", () => {
  assert.deepEqual(
    terapeutaNavItems(false).map((i) => [i.label, i.href]),
    [["Hoje", "/terapeuta"], ["Agenda", "/terapeuta/agenda"], ["Pacientes", "/terapeuta/pacientes"], ["Prontuário", "/terapeuta/prontuario"]],
  );
  assert.deepEqual(terapeutaNavItems(true).at(-1), { key: "pts", href: "/terapeuta/pts/novo", label: "Novo PTS" });
});

test("item ativo pelo caminho", () => {
  assert.equal(terapeutaActiveKey("/terapeuta"), "hoje");
  assert.equal(terapeutaActiveKey("/terapeuta/evolucao/abc"), "hoje");
  assert.equal(terapeutaActiveKey("/terapeuta/pacientes"), "pacientes");
  assert.equal(terapeutaActiveKey("/terapeuta/paciente/123"), "prontuario");
  assert.equal(terapeutaActiveKey("/terapeuta/prontuario"), "prontuario");
  assert.equal(terapeutaActiveKey("/terapeuta/pts/novo"), "pts");
  assert.equal(terapeutaActiveKey("/outra"), null);
  assert.equal(terapeutaActiveKey(null), null);
});

test("evolução aberta por quem não é terapeuta esconde a navegação", () => {
  assert.equal(hideTerapeutaNav("/terapeuta/evolucao/1", "gestor"), true);
  assert.equal(hideTerapeutaNav("/terapeuta/evolucao/1", "terapeuta"), false);
  assert.equal(hideTerapeutaNav("/terapeuta/agenda", "gestor"), false);
});
