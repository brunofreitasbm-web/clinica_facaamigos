"use client";

import { useTransition } from "react";
import { useToast } from "@/components/toast-provider";
import { inviteFamilies } from "./actions";

/** `familyKey` null = todas as que podem receber (pede confirmação, porque envia e-mail a várias pessoas). */
export function InviteButton({ familyKey, label, count }: { familyKey: string | null; label: string; count?: number }) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className={`btn text-xs ${familyKey === null ? "btn-secondary" : "btn-ghost"}`}
      disabled={isPending}
      onClick={() => {
        if (familyKey === null && !window.confirm(`Enviar o convite por e-mail para ${count} família(s)?`)) return;
        startTransition(async () => {
          const r = await inviteFamilies(familyKey);
          if (!r.success) return toast(r.error, "error");
          if (r.failed > 0) return toast(`${r.sent} enviado(s), ${r.failed} falharam. Tente de novo.`, "error");
          toast(r.sent === 1 ? "Convite enviado." : `${r.sent} convites enviados.`);
        });
      }}
    >
      {isPending ? "Enviando…" : label}
    </button>
  );
}
