import test from "node:test";
import assert from "node:assert/strict";
import { minuteOfDayInTimeZone } from "../lib/timezone.ts";

const CLINIC_TIMEZONE = "America/Sao_Paulo";

// Oráculo 1: lib/evaluation-offer-wave.ts e lib/portal-invite.ts (idênticas entre si).
function origWavePortal(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: CLINIC_TIMEZONE, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(instant);
  return (Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24) * 60 + Number(parts.find((p) => p.type === "minute")?.value ?? 0);
}

// Oráculo 2: lib/evaluation-offer-slots.ts (escrita em passos).
function origSlots(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: CLINIC_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

// Oráculo 3: lib/evaluation-allocation.ts (format + split).
function origAllocation(instant: Date): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: CLINIC_TIMEZONE, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(instant)
    .split(":")
    .map(Number);
  return (h % 24) * 60 + m;
}

function grade(): Date[] {
  const out: Date[] = [];
  const start = Date.UTC(2025, 0, 1, 0, 0, 0);
  // Varre o ano a cada 7min13s (cobre todas as horas/minutos, virada de dia, mudanças de offset).
  for (let t = start; t < start + 366 * 86400000; t += 433000) out.push(new Date(t));
  // Bordas explícitas: meia-noite local, 23:59, 00:00 UTC, 03:00 UTC (= 00:00 BRT), virada de ano.
  for (const iso of [
    "2025-01-01T00:00:00Z", "2025-01-01T02:59:59Z", "2025-01-01T03:00:00Z", "2025-06-15T02:59:00Z",
    "2025-06-15T03:00:00Z", "2025-12-31T23:59:59Z", "2026-02-28T14:30:00Z", "2024-02-29T12:00:00Z",
    "2019-02-17T02:00:00Z", "2019-02-17T03:00:00Z", "1970-01-01T00:00:00Z", "2030-07-04T15:45:00Z",
  ]) out.push(new Date(iso));
  return out;
}

test("minuteOfDayInTimeZone(CLINIC_TIMEZONE) igual às quatro cópias originais", () => {
  const g = grade();
  assert.ok(g.length > 1000);
  for (const d of g) {
    const got = minuteOfDayInTimeZone(d, CLINIC_TIMEZONE);
    assert.equal(got, origWavePortal(d));
    assert.equal(got, origSlots(d));
    assert.equal(got, origAllocation(d));
    assert.ok(got >= 0 && got < 1440);
  }
});

test("Date inválida: mesmo comportamento da cópia original (lança RangeError nas duas)", () => {
  const bad = new Date("lixo");
  assert.throws(() => origWavePortal(bad), RangeError);
  assert.throws(() => origAllocation(bad), RangeError);
  assert.throws(() => minuteOfDayInTimeZone(bad, CLINIC_TIMEZONE), RangeError);
});

test("outro fuso respeita o parâmetro", () => {
  assert.equal(minuteOfDayInTimeZone(new Date("2025-06-15T12:00:00Z"), "UTC"), 720);
  assert.equal(minuteOfDayInTimeZone(new Date("2025-06-15T12:00:00Z"), CLINIC_TIMEZONE), 540);
});
