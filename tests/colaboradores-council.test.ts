import test from "node:test";
import assert from "node:assert/strict";
import { formatCouncil } from "../app/gestor/cadastros/colaboradores/council.ts";

test("mostra conselho, número e UF em uma linha", () => {
  assert.equal(formatCouncil({ councilType: "CRP", councilNumber: "01/00100", councilUf: "PA" }), "CRP 01/00100 · PA");
});

test("sem UF ou sem número mostra só o que existe", () => {
  assert.equal(formatCouncil({ councilType: "CRP", councilNumber: "01/00100", councilUf: null }), "CRP 01/00100");
  assert.equal(formatCouncil({ councilType: "CRM", councilNumber: null, councilUf: null }), "CRM");
});

test("sem nada cadastrado mostra traço", () => {
  assert.equal(formatCouncil({ councilType: null, councilNumber: " ", councilUf: "PA" }), "—");
});
