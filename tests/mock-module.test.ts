import { test, mock } from "node:test";
import assert from "node:assert/strict";

test("mock.module resolve o alias e substitui um módulo de produção", async () => {
  mock.module("@/lib/clinic-identity", { namedExports: { CLINIC_BRAND: "FAKE" } });
  const m = await import("@/lib/clinic-identity");
  assert.equal(m.CLINIC_BRAND, "FAKE");
  mock.reset();
});
