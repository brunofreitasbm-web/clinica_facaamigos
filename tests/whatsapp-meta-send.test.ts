// Envio pela Cloud API: a conta de mensagens (META_WABA_ID) vai no corpo quando configurada.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

mock.module("@/lib/twilio", { namedExports: { formatE164Phone: (p: string) => p } });

const KEYS = ["META_PHONE_NUMBER_ID", "META_ACCESS_TOKEN", "META_WABA_ID"];
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of KEYS) delete process.env[k];
});

test("messaging_account_id acompanha o envio só quando META_WABA_ID existe", async () => {
  const { sendMetaWhatsApp } = await import("@/lib/whatsapp/meta");
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ messages: [{ id: "wamid.1" }] });
  }) as unknown as typeof fetch;
  process.env.META_PHONE_NUMBER_ID = "PN1";
  process.env.META_ACCESS_TOKEN = "token";

  const sent = await sendMetaWhatsApp({ to: "+559188887777", message: "Oi" });
  assert.deepEqual(sent, { success: true, channel: "whatsapp", messageId: "wamid.1" });
  assert.equal("messaging_account_id" in bodies[0], false);

  process.env.META_WABA_ID = "WABA1";
  await sendMetaWhatsApp({ to: "+559188887777", message: "Oi" });
  assert.equal(bodies[1].messaging_account_id, "WABA1");
});
