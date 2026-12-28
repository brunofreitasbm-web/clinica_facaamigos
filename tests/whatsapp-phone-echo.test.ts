// tests/whatsapp-phone-echo.test.ts
//
// Mensagem digitada no celular (coexistência): vira resposta humana e pausa o bot.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const writes: { table: string; op: string; row: Record<string, unknown> }[] = [];
let insertError: { code: string } | null = null;
mock.module("@/lib/supabase/admin", {
  namedExports: {
    createAdminClient: () => ({
      from: (table: string) => ({
        insert: async (row: Record<string, unknown>) => (writes.push({ table, op: "insert", row }), { error: insertError }),
        update: (row: Record<string, unknown>) => ({ eq: async () => (writes.push({ table, op: "update", row }), { error: null }) }),
      }),
    }),
  },
});
mock.module("@/lib/twilio", {
  namedExports: {
    buildMessagePreview: (b: string) => b,
    resolvePatientFromPhone: async () => null,
    findOrCreateConversation: async (p: { phoneNumber: string }) => ({ id: `conv:${p.phoneNumber}`, patient_id: null, guardian_id: null }),
  },
});

const echo = { messageId: "e1", phone: "+559188887777", body: "Bom dia", mediaUrl: null, sentAt: "2026-12-28T12:00:00.000Z" };

test("grava como atendente e pausa o bot", async () => {
  const { recordPhoneEcho } = await import("@/lib/whatsapp/phone-echo");
  await recordPhoneEcho(echo);
  assert.equal(writes[0].row.sender_type, "agent");
  assert.equal(writes[0].row.direction, "outbound");
  assert.equal(writes[0].row.conversation_id, "conv:+559188887777");
  assert.equal(writes[1].row.is_bot_active, false);
});

test("eco repetido ainda pausa o bot; outro erro de banco sobe para a Meta reenviar", async () => {
  const { recordPhoneEcho } = await import("@/lib/whatsapp/phone-echo");
  writes.length = 0;
  insertError = { code: "23505" };
  await recordPhoneEcho(echo);
  assert.equal(writes[1].op, "update");
  insertError = { code: "08006" };
  await assert.rejects(recordPhoneEcho(echo));
});
