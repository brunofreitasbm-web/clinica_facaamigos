"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(fn: () => Promise<{ success: true } | { success: false; error: string }>, onDone?: () => void) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.success) {
        setError(res.error);
        return;
      }
      onDone?.();
      router.refresh();
    });
  }
  return { pending, error, run, setError };
}
