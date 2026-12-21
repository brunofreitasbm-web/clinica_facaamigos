// tests/linkify.test.ts
// Endereços nos recados do mural viram link; o resto do texto fica igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkify } from "../lib/linkify-pure.ts";

test("endereço sem https vira link https e a pontuação final fica fora", () => {
  assert.deepEqual(linkify("Acesse: institutofacaamigos.com.br/direitos."), [
    { kind: "text", text: "Acesse: " },
    { kind: "link", text: "institutofacaamigos.com.br/direitos", href: "https://institutofacaamigos.com.br/direitos" },
    { kind: "text", text: "." },
  ]);
});

test("endereço com https é mantido", () => {
  const parts = linkify("Veja https://institutofacaamigos.com.br/aprender e volte");
  assert.equal(parts.length, 3);
  assert.deepEqual(parts[1], {
    kind: "link",
    text: "https://institutofacaamigos.com.br/aprender",
    href: "https://institutofacaamigos.com.br/aprender",
  });
});

test("texto sem endereço e e-mail não viram link", () => {
  assert.deepEqual(linkify("Oi, família! Tudo bem?"), [{ kind: "text", text: "Oi, família! Tudo bem?" }]);
  assert.ok(linkify("Escreva para contato@institutofacaamigos.com.br").every((p) => p.kind === "text"));
});

test("nunca gera link que não seja http(s)", () => {
  for (const p of linkify("javascript:alert(1) ftp://x.com.br data:text/html institutofacaamigos.com.br")) {
    if (p.kind === "link") assert.match(p.href, /^https?:\/\//);
  }
});
