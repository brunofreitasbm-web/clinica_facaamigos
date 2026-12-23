"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useToast } from "@/components/toast-provider";
import { confirmFamilyHealth } from "./family-health-actions";
import type { FamilyHealthAlert } from "./family-health";

export function FamilyHealthRow({ alert }: { alert: FamilyHealthAlert }) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <span className="min-w-0 text-sm text-ink">
        <strong>{alert.full_name}</strong>: a família atualizou a saúde. Alergias: {alert.allergies || "não informado"}.
        Medicação: {alert.medication || "não informado"}.
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <Link href={`/recepcao/pacientes/${alert.id}?secao=cadastro`} className="btn btn-ghost text-xs">
          Abrir ficha
        </Link>
        <button
          type="button"
          className="btn btn-secondary text-xs"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const r = await confirmFamilyHealth(alert.id, alert.family_health_review_at);
              if (!r.success) toast(r.error ?? "Tente de novo.", "error");
            })
          }
        >
          {isPending ? "Salvando…" : "Conferido"}
        </button>
      </span>
    </li>
  );
}
