import { test } from "node:test";
import assert from "node:assert/strict";
import { comparativoAbsoluto, comparativoPct, rotuloPrazo, taxaAtraso, variacaoPct } from "../lib/asaas/painel-pure.ts";

test("variação sobre o mês anterior", () => {
  assert.equal(variacaoPct(1120, 1000), 12);
  assert.equal(variacaoPct(500, 0), null);
  assert.equal(variacaoPct(500, null), null);
});

test("comparativo em %: seta, texto e se foi bom ou ruim", () => {
  assert.deepEqual(comparativoPct(1120, 1000, "maior"), { texto: "▲ 12% vs. mês anterior", tom: "bom" });
  assert.deepEqual(comparativoPct(800, 1000, "maior"), { texto: "▼ 20% vs. mês anterior", tom: "ruim" });
  assert.equal(comparativoPct(120, 100, "menor").tom, "ruim"); // atraso subindo é ruim
  assert.equal(comparativoPct(100, 100, "maior").tom, "neutro");
  assert.equal(comparativoPct(100, 0, "maior").tom, "neutro");
});

test("comparativo em pontos percentuais e dias", () => {
  assert.deepEqual(comparativoAbsoluto(8, 12.5, "pp", "menor"), { texto: "▼ 4,5 p.p. vs. mês anterior", tom: "bom" });
  assert.equal(comparativoAbsoluto(3, 1, "dias", "menor").texto, "▲ 2 dias vs. mês anterior");
  assert.equal(comparativoAbsoluto(1, null, "dias", "menor").tom, "neutro");
});

test("taxa de atraso e rótulo de prazo", () => {
  assert.equal(taxaAtraso("250", "1000"), 25);
  assert.equal(taxaAtraso(10, 0), 0);
  assert.equal(rotuloPrazo(0), "No vencimento");
  assert.equal(rotuloPrazo(2.4), "2 dias após o vencimento");
  assert.equal(rotuloPrazo(-1), "1 dia antes do vencimento");
  assert.equal(rotuloPrazo(null), "—");
});
