import { test } from "node:test";
import assert from "node:assert/strict";
import { OTHER_PROTOCOLS } from "../lib/playground/report-other-texts.ts";
import { percent, protocolBlocks } from "../lib/playground/report-other-pure.ts";
import { PROTOCOL_TEMPLATES } from "../lib/protocol-templates/index.ts";

test("todo domínio dos modelos tem texto no relatório, e nada sobra", () => {
  for (const [name, text] of Object.entries(OTHER_PROTOCOLS)) {
    const template = PROTOCOL_TEMPLATES[name as keyof typeof PROTOCOL_TEMPLATES];
    assert.ok(template, name);
    const expected = new Set(template.domains.map((d) => d.domain.replace(/^[A-Z]\. /, "")));
    assert.deepEqual(new Set(text.domains.map((d) => d.name)), expected, name);
  }
});

test("AFLS lista só o protocolo avaliado e compara com a avaliação anterior", () => {
  const area = (scores: number[]) => [
    { protocol: "afls", area: "Banho", items: scores.map((score, i) => ({ code: `B${i}`, score })) },
  ];
  const [block, ...rest] = protocolBlocks(area([4, 2]), [area([2, 2])]);
  assert.equal(rest.length, 0);
  assert.equal(block.results.length, 8);
  const bath = block.results.find((r) => r.label === "Banho")!;
  assert.deepEqual([bath.points, bath.max, bath.average, bath.nextItem], [6, 8, 3.75, "B1"]);
  assert.equal(percent(block.results).value, 75);
  assert.deepEqual([block.previous!.change.gained, block.previous!.change.kept], [1, 1]);
});

test("protocolo sem texto não entra", () => {
  assert.deepEqual(protocolBlocks([{ protocol: "abfw", area: "x", items: [{ code: "1", score: 1 }] }], []), []);
});
