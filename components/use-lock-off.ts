"use client";

import { useEffect, useState } from "react";
import { fetchDisabledLocks } from "@/app/actions/locks";
import type { LockKey } from "@/lib/locks";

/** true só quando o gestor desligou a trava; enquanto carrega, vale travado. */
export function useLockOff(key: LockKey): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    fetchDisabledLocks().then((disabled) => setOff(disabled.includes(key)), () => {});
  }, [key]);
  return off;
}
