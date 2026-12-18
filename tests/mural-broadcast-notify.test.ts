// tests/mural-broadcast-notify.test.ts
// Envio do e-mail de aviso do mural: um e-mail por entrega pendente com
// endereço, falha de uma não derruba as outras, e o resultado de cada envio é
// gravado para o reenvio da rodada seguinte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { notifyPendingDeliveries, type PendingDelivery } from "../lib/mural-broadcast-notify.ts";

const d = (n: number, email: string | null = `r${n}@test.local`): PendingDelivery => ({
  broadcastId: "b1",
  profileId: `p${n}`,
  guardianName: `Responsável ${n}`,
  email,
});

function setup(pending: PendingDelivery[], send?: (to: string) => Promise<{ success: boolean; error?: string }>) {
  const sent: { to: string; subject: string }[] = [];
  const marks: { profileId: string; ok: boolean; error?: string }[] = [];
  const deps = {
    fetchPending: async (limit: number) => pending.slice(0, limit),
    send: async (m: { to: string; subject: string; html: string; text: string }) => {
      sent.push({ to: m.to, subject: m.subject });
      return send ? send(m.to) : { success: true };
    },
    mark: async (x: PendingDelivery, r: { ok: true } | { ok: false; error: string }) => {
      marks.push({ profileId: x.profileId, ok: r.ok, error: r.ok ? undefined : r.error });
    },
    portalUrl: "https://x.test/familia",
  };
  return { deps, sent, marks };
}

test("envia um e-mail por entrega e marca cada uma como enviada", async () => {
  const { deps, sent, marks } = setup([d(1), d(2)]);
  const r = await notifyPendingDeliveries(deps);
  assert.deepEqual(r, { sent: 2, failed: 0 });
  assert.deepEqual(sent.map((s) => s.to).sort(), ["r1@test.local", "r2@test.local"]);
  assert.ok(sent.every((s) => s.subject === "Tem novidade no mural da família"));
  assert.deepEqual(marks.map((m) => m.ok), [true, true]);
});

test("entrega sem e-mail é ignorada: não envia, não marca e não conta", async () => {
  const { deps, sent, marks } = setup([d(1, null), d(2, "   ")]);
  const r = await notifyPendingDeliveries(deps);
  assert.deepEqual(r, { sent: 0, failed: 0 });
  assert.equal(sent.length, 0);
  assert.equal(marks.length, 0);
});

test("falha de envio é gravada e a rodada continua", async () => {
  const { deps, marks } = setup([d(1), d(2)], async (to) =>
    to === "r1@test.local" ? { success: false, error: "caixa cheia" } : { success: true },
  );
  const r = await notifyPendingDeliveries(deps);
  assert.deepEqual(r, { sent: 1, failed: 1 });
  const m1 = marks.find((m) => m.profileId === "p1");
  assert.equal(m1?.ok, false);
  assert.equal(m1?.error, "caixa cheia");
  assert.equal(marks.find((m) => m.profileId === "p2")?.ok, true);
});

test("exceção no envio conta como falha e não derruba a rodada", async () => {
  const { deps, marks } = setup([d(1), d(2)], async (to) => {
    if (to === "r1@test.local") throw new Error("rede caiu");
    return { success: true };
  });
  const r = await notifyPendingDeliveries(deps);
  assert.deepEqual(r, { sent: 1, failed: 1 });
  assert.match(marks.find((m) => m.profileId === "p1")?.error ?? "", /rede caiu/);
});

test("respeita o limite informado", async () => {
  const { deps, sent } = setup([d(1), d(2), d(3)]);
  const r = await notifyPendingDeliveries({ ...deps, limit: 2 });
  assert.deepEqual(r, { sent: 2, failed: 0 });
  assert.equal(sent.length, 2);
});
