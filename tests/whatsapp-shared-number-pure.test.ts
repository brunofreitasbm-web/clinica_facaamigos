import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameInbound } from "../lib/whatsapp/shared-number-pure.ts";

const from = "whatsapp:+559188887777";

test("mesma mensagem: telefone (com ou sem o 9) e texto iguais", () => {
  assert.equal(isSameInbound({ from, body: "Oi " }, { from: "whatsapp:+5591988887777", body: "Oi" }), true);
  assert.equal(isSameInbound({ from, body: "Oi" }, { from, body: "Tudo bem?" }), false);
  assert.equal(isSameInbound({ from, body: "Oi" }, { from: "whatsapp:+559188880000", body: "Oi" }), false);
});

test("anexo casa com anexo, nunca com texto; localização casa com o marcador da Meta", () => {
  assert.equal(isSameInbound({ from, body: "guia.pdf", mediaUrl0: "https://a" }, { from, body: "", mediaUrl0: "https://b" }), true);
  assert.equal(isSameInbound({ from, body: "", mediaUrl0: "https://a" }, { from, body: "" }), false);
  assert.equal(isSameInbound({ from, body: "" }, { from, body: "[Localização]" }), true);
});
