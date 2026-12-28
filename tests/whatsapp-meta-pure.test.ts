// tests/whatsapp-meta-pure.test.ts
//
// Tradução clínica ↔ Cloud API da Meta (lib/whatsapp/meta-pure.ts), com o catálogo real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  buildMetaMessage,
  buildTemplateCreation,
  isMetaMediaRef,
  isValidMetaSignature,
  parseMetaWebhook,
  placeholdersOf,
  type ContentCatalog,
} from "../lib/whatsapp/meta-pure.ts";

const catalog: ContentCatalog = JSON.parse(readFileSync(new URL("../lib/whatsapp/meta-content-catalog.json", import.meta.url), "utf8"));
const sidOf = (name: string) => Object.keys(catalog).find((sid) => catalog[sid].name === name)!;
const allVars = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), `v${i + 1}`]));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const build = (options: Partial<Parameters<typeof buildMetaMessage>[0]>): any => {
  const built = buildMetaMessage({ to: "+559199998888", message: "oi", ...options }, catalog);
  assert.ok("payload" in built, "error" in built ? built.error : "");
  return built.payload;
};

test("texto livre sai com o número só em dígitos", () => {
  assert.deepEqual(build({}), {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: "559199998888",
    type: "text",
    text: { body: "oi", preview_url: true },
  });
  assert.ok("error" in buildMetaMessage({ to: "", message: "oi" }, catalog));
});

test("mídia por link: tipo pela extensão, ignorando a query da URL assinada", () => {
  assert.deepEqual(build({ mediaUrl: ["https://x/a/foto.JPG?token=1"] }).image, { link: "https://x/a/foto.JPG?token=1", caption: "oi" });
  assert.deepEqual(build({ mediaUrl: ["https://x/a/guia%20nova.pdf?token=1"], message: "" }).document, {
    link: "https://x/a/guia%20nova.pdf?token=1",
    filename: "guia nova.pdf",
  });
});

test("todo conteúdo do catálogo vira mensagem e, se for template, cadastro", () => {
  for (const [sid, entry] of Object.entries(catalog)) {
    const payload = build({ contentSid: sid, contentVariables: allVars });
    assert.equal(payload.type, entry.category ? "template" : "interactive", entry.name);
    const creation = buildTemplateCreation(entry);
    assert.equal(creation === null, entry.category === null, entry.name);
    assert.ok(!JSON.stringify([payload, creation]).includes("\uFFFD"), entry.name);
  }
});

test("template: variáveis na ordem numérica e sem quebra de linha", () => {
  const [sid, entry] = Object.entries(catalog).find(([, e]) => e.category === "UTILITY" && placeholdersOf(Object.values(e.types)[0].body).length > 1)!;
  const names = placeholdersOf(Object.values(entry.types)[0].body);
  const vars = Object.fromEntries(names.map((n) => [n, `linha ${n}\nfim`]));
  const body = build({ contentSid: sid, contentVariables: vars }).template.components[0];
  assert.deepEqual(body.parameters.map((p: { text: string }) => p.text), names.map((n) => `linha ${n} fim`));
});

test("template: variável vazia e id desconhecido viram erro claro, sem chamar a Meta", () => {
  const sid = sidOf("fa_clinica_lembrete_agendamento");
  assert.match((buildMetaMessage({ to: "1", message: "", contentSid: sid, contentVariables: {} }, catalog) as { error: string }).error, /faltou preencher/);
  assert.match((buildMetaMessage({ to: "1", message: "", contentSid: "HXzzz" }, catalog) as { error: string }).error, /catálogo/);
});

test("botões levam o mesmo id que os bots esperam de volta", () => {
  const { components } = build({ contentSid: sidOf("fa_clinica_nps_retro"), contentVariables: allVars }).template;
  const ids = components.filter((c: { type: string }) => c.type === "button").map((c: { parameters: { payload: string }[] }) => c.parameters[0].payload);
  assert.deepEqual(ids, ["nps_otimo", "nps_bom", "nps_melhorar"]);
});

test("código do portal vai no texto e no botão de copiar", () => {
  const { components } = build({ contentSid: sidOf("fa_clinica_portal_codigo_v1"), contentVariables: { "1": "123456" } }).template;
  assert.deepEqual(components, [
    { type: "body", parameters: [{ type: "text", text: "123456" }] },
    { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] },
  ]);
});

test("menus respeitam os limites da Meta (10 itens, 24/72 caracteres, 3 botões de 20)", () => {
  for (const [sid, entry] of Object.entries(catalog).filter(([, e]) => !e.category)) {
    const { interactive } = build({ contentSid: sid, contentVariables: allVars });
    const rows = interactive.action.sections?.[0].rows ?? [];
    assert.ok(rows.length <= 10, entry.name);
    for (const r of rows) assert.ok(r.title.length <= 24 && (r.description ?? "").length <= 72, `${entry.name}: ${r.title}`);
    const buttons = interactive.action.buttons ?? [];
    assert.ok(buttons.length <= 3 && buttons.every((b: { reply: { title: string } }) => b.reply.title.length <= 20), entry.name);
    if (rows.length > 0) assert.ok(interactive.action.button.length <= 20, entry.name);
  }
});

test("assinatura: só aceita o HMAC do corpo cru com o segredo certo", () => {
  const sign = (body: string, secret: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(isValidMetaSignature("{}", sign("{}", "s"), "s"), true);
  assert.equal(isValidMetaSignature("{ }", sign("{}", "s"), "s"), false);
  assert.equal(isValidMetaSignature("{}", sign("{}", "x"), "s"), false);
  assert.equal(isValidMetaSignature("{}", sign("{}", ""), ""), false);
  assert.equal(isValidMetaSignature("{}", null, "s"), false);
  assert.equal(isValidMetaSignature("{}", "sha256=zz", "s"), false);
});

const metadata = { display_phone_number: "+55 91 3000-0000", phone_number_id: "PN1" };
const wrap = (...values: object[]) => ({ entry: values.map((value) => ({ changes: [{ value: { metadata, ...value } }] })) });

test("entrada: lê todas as mensagens do lote, com texto, botão, lista e mídia", () => {
  const { inbound } = parseMetaWebhook(
    wrap(
      {
        messages: [
          { id: "w1", from: "559188887777", type: "text", text: { body: "Oi" } },
          { id: "w2", from: "559188887777", type: "button", button: { text: "Ver horários", payload: "eval_yes" } },
        ],
      },
      {
        messages: [
          { id: "w3", from: "559188887777", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "menu_plano", title: "Plano de saúde" } } },
          { id: "w4", from: "559188887777", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "nav_back", title: "Voltar" } } },
          { id: "w5", from: "559188887777", type: "document", document: { id: "99", mime_type: "application/pdf", caption: "guia" } },
        ],
      },
    ),
    "PN1",
  );
  assert.deepEqual(inbound.map((m) => m.messageSid), ["w1", "w2", "w3", "w4", "w5"]);
  assert.equal(inbound[0].from, "whatsapp:+559188887777");
  assert.equal(inbound[0].to, "whatsapp:+559130000000");
  assert.deepEqual([inbound[1].body, inbound[1].buttonPayload], ["Ver horários", "eval_yes"]);
  assert.equal(inbound[2].listId, "menu_plano");
  assert.equal(inbound[3].buttonPayload, "nav_back");
  assert.equal(inbound[4].body, "guia");
  assert.equal(inbound[4].mediaContentType0, "application/pdf");
  assert.ok(isMetaMediaRef(inbound[4].mediaUrl0));
});

test("entrada: ignora reação, aviso do sistema e outro número; sinaliza contato sem telefone", () => {
  const events = parseMetaWebhook(
    wrap(
      { messages: [{ id: "r", from: "55", type: "reaction" }, { id: "s", from: "55", type: "system" }, { id: "u", type: "text", text: { body: "oi" } }] },
      { metadata: { phone_number_id: "OUTRO" }, messages: [{ id: "x", from: "55", type: "text", text: { body: "oi" } }] },
    ),
    "PN1",
  );
  assert.deepEqual(events.inbound, []);
  assert.deepEqual(events.withoutPhone, ["u"]);
  assert.deepEqual(parseMetaWebhook({}, "PN1").inbound, []);
});

test("eco do celular: a conversa é a do destinatário, não a do número da clínica", () => {
  const { echoes } = parseMetaWebhook(
    wrap({ message_echoes: [{ id: "e1", from: "559130000000", to: "559188887777", timestamp: "1767000000", type: "text", text: { body: "Bom dia" } }] }),
    "PN1",
  );
  assert.deepEqual(echoes, [{ messageId: "e1", phone: "+559188887777", body: "Bom dia", mediaUrl: null, sentAt: new Date(1767000000_000).toISOString() }]);
});

test("status: guarda o código de erro da Meta", () => {
  const { statuses } = parseMetaWebhook(wrap({ statuses: [{ id: "a", status: "read" }, { id: "b", status: "failed", errors: [{ code: 131047 }] }] }), "PN1");
  assert.deepEqual(statuses, [
    { messageId: "a", status: "read", errorCode: "" },
    { messageId: "b", status: "failed", errorCode: "131047" },
  ]);
});
