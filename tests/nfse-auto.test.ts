import { test } from "node:test";
import assert from "node:assert/strict";
import { elegivelParaNotaAuto } from "../lib/nfse/auto-pure.ts";

const agora = Date.parse("2026-12-14T15:00:00Z");
const base = { status: "pago", plan_type: "particular", paid_at: "2026-12-10T12:00:00Z", nfse_auto_tentada_em: null };

test("nota automática: só particular pago, ainda não tentado e pago há até 30 dias", () => {
  assert.equal(elegivelParaNotaAuto(base, agora), true);
  assert.equal(elegivelParaNotaAuto({ ...base, status: "pendente" }, agora), false);
  assert.equal(elegivelParaNotaAuto({ ...base, plan_type: "reembolso_assistido" }, agora), false);
  assert.equal(elegivelParaNotaAuto({ ...base, nfse_auto_tentada_em: "2026-12-11T00:00:00Z" }, agora), false);
  assert.equal(elegivelParaNotaAuto({ ...base, paid_at: null }, agora), false);
  assert.equal(elegivelParaNotaAuto({ ...base, paid_at: "2026-10-01T00:00:00Z" }, agora), false);
});
