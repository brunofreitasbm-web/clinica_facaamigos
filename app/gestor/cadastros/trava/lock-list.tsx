"use client";

import { useState, useTransition } from "react";
import { LOCKS, isLockOn } from "@/lib/locks";
import { setLock } from "./actions";

export function LockList({ disabled }: { disabled: string[] }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col">
      {error && (
        <p role="alert" className="text-base text-status-negative-text">
          {error}
        </p>
      )}
      {LOCKS.map((lock) => {
        const on = isLockOn(disabled, lock.key);
        return (
          <div key={lock.key} className="flex items-center justify-between gap-4 border-b py-3.5" style={{ borderColor: "var(--color-divider)" }}>
            <div>
              <div className="text-lg font-semibold">{lock.title}</div>
              <div className="text-sm text-ink-soft">{on ? lock.effect : lock.off}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={lock.title}
              disabled={isPending}
              className={`btn min-h-11 min-w-28 justify-center ${on ? "btn-primary" : "btn-secondary"}`}
              onClick={() => {
                setError(null);
                startTransition(async () => {
                  const result = await setLock(lock.key, !on);
                  if (!result.success) setError(result.error ?? "Não foi possível salvar.");
                });
              }}
            >
              {on ? "Ligada" : "Desligada"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
