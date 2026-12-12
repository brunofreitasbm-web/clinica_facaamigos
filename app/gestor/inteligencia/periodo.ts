export type PeriodRange = {
  startISO: string;
  endISO: string;
  prevStartISO: string;
  prevEndISO: string;
};

export type LiveWindows = {
  todayStart: Date;
  todayEnd: Date;
  weekStart: Date;
  weekEnd: Date;
  monthStart: Date;
  monthEnd: Date;
};

export function resolvePeriodRange(periodKey: string, now: Date, defaultStart: string, defaultEnd: string): PeriodRange {
  let startISO = defaultStart;
  let endISO = defaultEnd;

  if (periodKey === "30days") {
    startISO = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    endISO = now.toISOString();
  } else if (periodKey === "prev_month") {
    const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prevMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59));
    startISO = prevMonthDate.toISOString();
    endISO = prevMonthEnd.toISOString();
  }

  const currentStart = new Date(startISO);
  const currentEnd = new Date(endISO);
  const durationMs = Math.max(86400000, currentEnd.getTime() - currentStart.getTime());
  const prevStartISO = new Date(currentStart.getTime() - durationMs).toISOString();
  const prevEndISO = startISO;

  return { startISO, endISO, prevStartISO, prevEndISO };
}

export function resolveLiveWindows(now: Date): LiveWindows {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);

  const weekDayIdx = (now.getDay() + 6) % 7;
  const weekStart = new Date(todayStart.getTime() - weekDayIdx * 24 * 60 * 60 * 1000);
  const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  return { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd };
}
