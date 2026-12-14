import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canTransitionDocumentRequestStatus,
  isValidDocumentRequestStatus,
  isValidDocumentRequestType,
  DOCUMENT_REQUEST_TYPES,
  DOCUMENT_REQUEST_TYPE_LABEL,
} from "../lib/document-requests-pure.ts";

describe("document-requests-pure", () => {
  it("validates request types and has labels for all of them", () => {
    for (const t of DOCUMENT_REQUEST_TYPES) {
      assert.equal(isValidDocumentRequestType(t), true);
      assert.ok(DOCUMENT_REQUEST_TYPE_LABEL[t].length > 0);
    }
    assert.equal(isValidDocumentRequestType("qualquer"), false);
  });

  it("validates statuses and allowed transitions", () => {
    assert.equal(isValidDocumentRequestStatus("solicitado"), true);
    assert.equal(isValidDocumentRequestStatus("inexistente"), false);
    assert.equal(canTransitionDocumentRequestStatus("solicitado", "em_preparo"), true);
    assert.equal(canTransitionDocumentRequestStatus("solicitado", "disponivel"), true);
    assert.equal(canTransitionDocumentRequestStatus("em_preparo", "disponivel"), true);
    assert.equal(canTransitionDocumentRequestStatus("disponivel", "solicitado"), false);
    assert.equal(canTransitionDocumentRequestStatus("recusado", "em_preparo"), false);
  });
});
