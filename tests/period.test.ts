import test from "node:test";
import assert from "node:assert/strict";
import {
  addCalendarDays,
  mondayOf,
  monthBounds,
  monthRange,
  monthStartOf,
  nextMonthStartOf,
  previousMonthStartOf,
} from "../lib/period.ts";
import { civilDateInTimeZone } from "../lib/timezone.ts";

// Oráculos: cópias originais, como estavam antes da unificação.
const pad = (n: number) => String(n).padStart(2, "0");

function origAddDaysIso(dateStr: string, n: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10);
}

function origAddDaysYmd(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function origMondayOf(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return origAddDaysIso(dateStr, dow === 0 ? -6 : 1 - dow);
}

function origMonthBounds(today: string) {
  const [y, m] = today.split("-").map(Number);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { monthStart, nextMonthStart: `${ny}-${String(nm).padStart(2, "0")}-01` };
}

function origMonthRange(competenceMonth: string) {
  const [y, m] = competenceMonth.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return { start, end };
}

function origNextFromMonthStart(today: string): string {
  const monthStart = `${today.slice(0, 7)}-01`;
  const [my, mm] = monthStart.split("-").map(Number);
  return new Date(Date.UTC(my, mm, 1)).toISOString().slice(0, 10);
}

function origPreviousMonth(today: string): string {
  const [y, m] = today.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function dateGrid(): string[] {
  const out: string[] = [];
  for (let t = Date.UTC(2023, 11, 1); t < Date.UTC(2028, 2, 3); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

test("addCalendarDays igual às cópias originais (ISO e ymd) em 4 anos, incl. bissexto e virada de ano", () => {
  for (const d of dateGrid()) {
    for (const n of [-400, -31, -7, -1, 0, 1, 6, 7, 30, 31, 366, 730]) {
      assert.equal(addCalendarDays(d, n), origAddDaysIso(d, n));
      assert.equal(addCalendarDays(d, n), origAddDaysYmd(d, n));
    }
  }
});

test("mondayOf igual à cópia original para todos os dias, domingo incluso", () => {
  for (const d of dateGrid()) assert.equal(mondayOf(d), origMondayOf(d));
  assert.equal(mondayOf("2026-11-29"), "2026-11-23");
  assert.equal(mondayOf("2026-11-30"), "2026-11-30");
});

test("monthBounds, monthStartOf e nextMonthStartOf iguais às cópias originais", () => {
  for (const d of dateGrid()) {
    assert.deepEqual(monthBounds(d), origMonthBounds(d));
    assert.equal(monthStartOf(d), `${d.slice(0, 7)}-01`);
    assert.equal(nextMonthStartOf(d), origNextFromMonthStart(d));
    assert.equal(previousMonthStartOf(d), origPreviousMonth(d));
  }
});

test("monthRange igual às cópias de finance-hub para cada competência YYYY-MM", () => {
  for (const d of dateGrid()) {
    const ym = d.slice(0, 7);
    assert.deepEqual(monthRange(ym), origMonthRange(ym));
    assert.deepEqual(monthBounds(ym), origMonthBounds(ym));
  }
});

test("viradas de mês e ano", () => {
  assert.deepEqual(monthBounds("2026-12-31"), { monthStart: "2026-12-01", nextMonthStart: "2027-01-01" });
  assert.equal(previousMonthStartOf("2026-01-15"), "2025-12-01");
  assert.deepEqual(monthRange("2028-02"), { start: "2028-02-01", end: "2028-03-01" });
});

test("meia-noite em America/Sao_Paulo: o mês vem do dia civil da clínica, não do UTC", () => {
  const tz = "America/Sao_Paulo";
  const lastNightBrt = civilDateInTimeZone(new Date("2026-12-01T02:59:59Z"), tz);
  const midnightBrt = civilDateInTimeZone(new Date("2026-12-01T03:00:00Z"), tz);
  assert.equal(lastNightBrt, "2026-11-30");
  assert.equal(midnightBrt, "2026-12-01");
  assert.deepEqual(monthBounds(lastNightBrt), { monthStart: "2026-11-01", nextMonthStart: "2026-12-01" });
  assert.deepEqual(monthBounds(midnightBrt), { monthStart: "2026-12-01", nextMonthStart: "2027-01-01" });
  assert.equal(addCalendarDays(lastNightBrt, 1), midnightBrt);
});
