"use client";

import { useTransition } from "react";
import { deleteTarget } from "./actions";

export function DeleteTargetButton({ targetId }: { targetId: string }) {
  const [isPending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          await deleteTarget(targetId);
        })
      }
      className="btn btn-link text-status-negative-text disabled:opacity-50"
    >
      {isPending ? "Removendo…" : "Remover"}
    </button>
  );
}
