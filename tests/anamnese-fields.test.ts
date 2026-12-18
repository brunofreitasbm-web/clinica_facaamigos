import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildAnamneseSections,
  getAnamneseSummary,
  getPresentedItems,
  normalizeAnamneseStructured,
  type AnamneseRecord,
} from "@/lib/anamnese-fields";

const baseRecord: AnamneseRecord = {
  id: "an-1",
  conductedAt: "2026-12-10T14:00:00.000Z",
  dateLabel: "10/12/2026 11:00",
  evaluatorName: "Dra. Ana",
  freeText: null,
  structured: {},
  presentedPillars: false,
  presentedAbsencePolicy: false,
  presentedProtocols: false,
  clinical: null,
};

describe("anamnese-fields", () => {
  it("normalizes structured json ignoring non-strings and empty whitespace", () => {
    const out = normalizeAnamneseStructured({
      chief_complaint: "  Atraso na fala  ",
      school: "   ",
      count: 42,
      nested: { a: 1 },
    });
    assert.deepEqual(out, {
      chief_complaint: "Atraso na fala",
      school: null,
      count: null,
      nested: null,
    });
    assert.deepEqual(normalizeAnamneseStructured(null), {});
    assert.deepEqual(normalizeAnamneseStructured([]), {});
  });

  it("builds only non-empty clinical and structured sections in order", () => {
    const sections = buildAnamneseSections({
      ...baseRecord,
      clinical: {
        cid: "F84.0",
        supportLevel: "Nível 1",
        comorbidities: null,
        medication: "   ",
        allergies: "Dipirona",
      },
      structured: {
        chief_complaint: "Dificuldade de interação social",
        school: "Escola Municipal · 2º ano",
        family_priorities: "Comunicação funcional",
      },
    });

    assert.equal(sections.length, 4);
    assert.deepEqual(
      sections.map((s) => s.title),
      [
        "Diagnóstico e Dados Clínicos",
        "Queixa e História Atual",
        "Contexto Familiar e Escolar",
        "Prioridades da Família",
      ],
    );
    assert.deepEqual(sections[0].items, [
      { label: "CID", value: "F84.0" },
      { label: "Nível de Suporte", value: "Nível 1" },
      { label: "Alergias", value: "Dipirona" },
    ]);
  });

  it("returns presented checklist labels only when true", () => {
    assert.deepEqual(
      getPresentedItems({
        presentedPillars: true,
        presentedAbsencePolicy: false,
        presentedProtocols: true,
      }),
      ["Pilares do método e estrutura do serviço", "Protocolos utilizados"],
    );
    assert.deepEqual(
      getPresentedItems({
        presentedPillars: false,
        presentedAbsencePolicy: false,
        presentedProtocols: false,
      }),
      [],
    );
  });

  it("derives summary from chief_complaint, then family_priorities, then freeText, then fallback", () => {
    assert.equal(
      getAnamneseSummary({
        structured: { chief_complaint: "Queixa principal", family_priorities: "Prioridade" },
        freeText: "Livre",
      }),
      "Queixa principal",
    );
    assert.equal(
      getAnamneseSummary({
        structured: { chief_complaint: null, family_priorities: "Prioridade" },
        freeText: "Livre",
      }),
      "Prioridade",
    );
    assert.equal(
      getAnamneseSummary({
        structured: {},
        freeText: "Observação livre",
      }),
      "Observação livre",
    );
    assert.equal(
      getAnamneseSummary({
        structured: {},
        freeText: "   ",
      }),
      "Registro de 1ª avaliação (anamnese).",
    );
  });
});

describe("anamnese-fields: edição por seção", () => {
  it("canEditAnamnese: só quem conduziu", async () => {
    const { canEditAnamnese } = await import("@/lib/anamnese-fields");
    assert.equal(canEditAnamnese("u1", "u1"), true);
    assert.equal(canEditAnamnese("u2", "u1"), false);
    assert.equal(canEditAnamnese(null, "u1"), false);
    assert.equal(canEditAnamnese("u1", null), false);
  });

  it("normalizeCid: aceita entrada flexível e normaliza", async () => {
    const { normalizeCid } = await import("@/lib/anamnese-fields");
    assert.deepEqual(normalizeCid(" f84.0 "), { ok: true, value: "F84.0" });
    assert.deepEqual(normalizeCid("f840"), { ok: true, value: "F84.0" });
    assert.deepEqual(normalizeCid("f84 6a02.0"), { ok: true, value: "F84, 6A02.0" });
    assert.deepEqual(normalizeCid("f84.0; f80.1 e q90.9, F84.0"), { ok: true, value: "F84.0, F80.1, Q90.9" });
    assert.deepEqual(normalizeCid("F84.0 + F90.0"), { ok: true, value: "F84.0, F90.0" });
    assert.deepEqual(normalizeCid("6a02.0"), { ok: true, value: "6A02.0" });
    assert.deepEqual(normalizeCid("CID 11 6A02, CID10 F840"), { ok: true, value: "6A02, F84.0" });
    assert.deepEqual(normalizeCid("   "), { ok: true, value: null });
    const bad = normalizeCid("autismo");
    assert.equal(bad.ok, false);
    assert.equal(normalizeCid("84.0").ok, false);
  });

  it("ANAMNESE_SECTIONS: ids únicos e Diagnóstico primeiro", async () => {
    const { ANAMNESE_SECTIONS, findAnamneseSection } = await import("@/lib/anamnese-fields");
    const ids = ANAMNESE_SECTIONS.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids[0], "diagnostico");
    assert.equal(findAnamneseSection("nao-existe"), undefined);
    for (const sec of ANAMNESE_SECTIONS) {
      const keys = sec.fields.map((f) => f.key);
      assert.equal(new Set(keys).size, keys.length, sec.id);
    }
  });
});
