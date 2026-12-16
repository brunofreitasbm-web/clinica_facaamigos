import { test } from "node:test";
import assert from "node:assert/strict";
import { timeOffToBusy } from "../lib/professional-time-off-pure.ts";
import { generateEvaluationCandidates } from "../lib/evaluation-offer-slots-pure.ts";

const toUtcMs = (date: string, min: number) => Date.parse(`${date}T00:00:00Z`) + min * 60_000;
const days = ["2026-12-21", "2026-12-22", "2026-12-23"]; // seg, ter, qua

test("período sem horário bloqueia o dia inteiro só do terapeuta indicado", () => {
  const busy = timeOffToBusy(
    [{ profile_id: "A", start_date: "2026-12-22", end_date: "2026-12-23", start_time: null, end_time: null }],
    days,
    ["A", "B"],
    toUtcMs,
  );
  assert.deepEqual(busy.map((b) => `${b.therapistId} ${b.date}`), ["A 2026-12-22", "A 2026-12-23"]);
});

test("profile_id nulo vale para todos e janela de horário é respeitada", () => {
  const busy = timeOffToBusy(
    [{ profile_id: null, start_date: "2026-12-21", end_date: "2026-12-21", start_time: "08:00:00", end_time: "10:00:00" }],
    days,
    ["A", "B"],
    toUtcMs,
  );
  assert.equal(busy.length, 2);
  assert.equal(busy[0].startMin, 480);
  assert.equal(busy[0].endMs - busy[0].startMs, 120 * 60_000);
});

test("o gerador do bot não oferece horário dentro do bloqueio", () => {
  const busy = timeOffToBusy(
    [{ profile_id: "A", start_date: "2026-12-22", end_date: "2026-12-22", start_time: null, end_time: null }],
    days,
    ["A"],
    toUtcMs,
  );
  const out = generateEvaluationCandidates({
    days,
    therapists: [{ id: "A", windows: new Map([[1, [[480, 600]]], [2, [[480, 600]]]]) }],
    roomIds: ["R1"],
    busy,
    businessHours: [1, 2].map((d) => ({ day_of_week: d, open_time: "08:00", close_time: "18:00" })) as never,
    closures: [],
    nowMs: 0,
    toUtcMs,
  });
  assert.ok(out.length > 0);
  assert.ok(out.every((c) => c.date === "2026-12-21"));
});
