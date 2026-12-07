import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOCKS, isLockOn, nextDisabledLocks } from "../lib/locks.ts";

test("sem nada gravado, toda trava vale", () => {
  for (const lock of LOCKS) assert.equal(isLockOn([], lock.key), true);
});

test("desligar e religar", () => {
  const off = nextDisabledLocks([], "checkin_recepcao", false);
  assert.equal(isLockOn(off, "checkin_recepcao"), false);
  assert.equal(isLockOn(nextDisabledLocks(off, "checkin_recepcao", true), "checkin_recepcao"), true);
});

test("travas aplicadas no banco usam as mesmas chaves", () => {
  const sql = ["20261207120000_clinic_locks", "20261207130000_lock_guia_checkout"]
    .map((name) => readFileSync(`supabase/migrations/${name}.sql`, "utf8"))
    .join(String.fromCharCode(10));
  const used = [...sql.matchAll(/patient_lock_on\([a-z.]+_id, '([a-z_]+)'\)/g)].map((m) => m[1]);
  assert.deepEqual(used.sort(), ["checkin_recepcao", "disponibilidade_terapeuta", "expediente_feriado", "falta_automatica", "guia_checkout"]);
  for (const key of used) assert.ok(LOCKS.some((lock) => lock.key === key));
});

test("a falta automática acompanha o check-in", () => {
  const off = nextDisabledLocks([], "checkin_recepcao", false);
  assert.equal(isLockOn(off, "falta_automatica"), false);
  assert.deepEqual(nextDisabledLocks(off, "checkin_recepcao", true), []);
});
