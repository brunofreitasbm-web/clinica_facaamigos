import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addEarliestNotes, isNoteWithinSla } from "@/app/gestor/nota-evolucao-sla";

describe("regra do prazo de 24h da evolução", () => {
  const ends = "2026-11-18T12:00:00.000Z";

  it("exatamente 24h depois do fim da sessão ainda está no prazo (inclusivo)", () => {
    assert.equal(isNoteWithinSla("2026-11-19T12:00:00.000Z", ends), true);
  });

  it("1 ms depois de 24h está fora do prazo", () => {
    assert.equal(isNoteWithinSla("2026-11-19T12:00:00.001Z", ends), false);
  });

  it("sem nota ou nota vazia não está no prazo; nota antes do fim da sessão está", () => {
    assert.equal(isNoteWithinSla(undefined, ends), false);
    assert.equal(isNoteWithinSla("", ends), false);
    assert.equal(isNoteWithinSla("2026-11-18T08:00:00.000Z", ends), true);
  });

  it("com várias notas da mesma sessão vale a mais antiga, mesmo entre chamadas", () => {
    const map = new Map<string, string>();
    addEarliestNotes(map, [
      { appointment_id: "a", created_at_server: "2026-11-19T10:00:00.000Z" },
      { appointment_id: "a", created_at_server: "2026-11-18T13:00:00.000Z" },
    ]);
    addEarliestNotes(map, [{ appointment_id: "a", created_at_server: "2026-11-20T00:00:00.000Z" }]);
    assert.equal(map.get("a"), "2026-11-18T13:00:00.000Z");
  });
});
