import test from "node:test";
import assert from "node:assert/strict";
import { pillDocumentCategory } from "../lib/patient-pills-pure";

test("pílula de documento aponta a categoria certa para anexar", () => {
  assert.equal(pillDocumentCategory("rg"), "documento_responsavel");
  assert.equal(pillDocumentCategory("laudo"), "laudo");
  assert.equal(pillDocumentCategory("carteirinha"), "carteirinha");
  assert.equal(pillDocumentCategory("pedido_medico"), "pedido_medico");
});

test("pílula sem documento não tem categoria", () => {
  assert.equal(pillDocumentCategory("email"), null);
  assert.equal(pillDocumentCategory("guia_vencendo"), null);
});
