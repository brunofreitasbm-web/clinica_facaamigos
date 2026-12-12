"use client";

import { useEffect, useState } from "react";
import { robotHealthAlert } from "@/lib/portal-robot-pure";
import { getRobotHealth } from "./actions";

type Health = { lastSeenAt: string | null; recentStatuses: string[]; lastError: string | null };

/**
 * Faixa em destaque quando o robô cai ou erra em sequência, no lugar do pontinho
 * "Robô ligado" que passava despercebido. Confere de novo a cada minuto.
 */
export function RobotHealthBanner() {
  const [health, setHealth] = useState<Health | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    const load = () =>
      getRobotHealth().then((res) => {
        if (!alive || !res.success) return;
        setHealth({ lastSeenAt: res.lastSeenAt, recentStatuses: res.recentStatuses, lastError: res.lastError });
        setNow(new Date());
      });
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!health) return null;
  const alert = robotHealthAlert({ ...health, now });
  if (!alert) return null;
  return (
    <div
      role="alert"
      className="rounded-xl border-2 border-status-negative-text bg-white px-4 py-3 text-[15px] font-semibold text-status-negative-text"
    >
      {alert.text}
    </div>
  );
}
