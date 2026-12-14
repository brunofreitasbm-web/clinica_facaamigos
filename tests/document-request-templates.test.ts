import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MISSING_DOCUMENT_TEMPLATES,
  buildMissingDocumentMessage,
} from "../lib/document-request-templates.ts";

const EXPECTED_ARTICLE: Record<string, "o" | "a"> = {
  laudo_medico: "o",
  pedido_medico: "o",
  carteirinha: "a",
  documento_responsavel: "o",
  certidao_nascimento: "a",
  comprovante_residencia: "o",
};

test("o artigo da cobrança concorda com o documento", () => {
  for (const template of MISSING_DOCUMENT_TEMPLATES) {
    assert.equal(template.article, EXPECTED_ARTICLE[template.key], template.key);
    const message = buildMissingDocumentMessage(template, "Ana Souza");
    assert.ok(
      message.includes(`ainda está faltando ${template.article} ${template.documentName}.`),
      `${template.key}: ${message}`,
    );
  }
});

test("carteirinha usa 'a' e laudo usa 'o'", () => {
  const byKey = (key: string) => MISSING_DOCUMENT_TEMPLATES.find((t) => t.key === key)!;
  assert.match(buildMissingDocumentMessage(byKey("carteirinha")), /ainda está faltando a \*carteirinha do plano de saúde\*/);
  assert.match(buildMissingDocumentMessage(byKey("laudo_medico")), /ainda está faltando o \*laudo médico\*/);
});
