"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, X } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { readyBannerTitle } from "@/lib/playground/ready-for-devolutiva-pure";
import { approveAllReadyForDevolutivaAction } from "@/app/terapeuta/devolutiva-ready-actions";

type Child = { patientId: string; patientName: string };

const DISMISS_KEY = "ready-devolutiva-dismissed";

/** Balão do avaliador ao entrar: quem já fez 5 avaliações e espera o OK da devolutiva. */
export function ReadyDevolutivaBalloon({ items }: { items: Child[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const signature = items.map((c) => c.patientId).join(",");

  // Fechar vale só para esta sessão do navegador: no próximo login volta, até o OK ser dado.
  useEffect(() => {
    setOpen(sessionStorage.getItem(DISMISS_KEY) !== signature);
  }, [signature]);

  if (!open || items.length === 0) return null;

  function dismiss() {
    sessionStorage.setItem(DISMISS_KEY, signature);
    setOpen(false);
  }

  function approveAll() {
    if (pending) return;
    start(async () => {
      const res = await approveAllReadyForDevolutivaAction();
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      if (res.total === 0) {
        toast("Nenhuma criança estava pendente de OK. Recarregue a página para atualizar a lista.", "info", undefined, 9000);
      } else if (res.failed.length === 0) {
        toast(`OK dado para ${res.sent} ${res.sent === 1 ? "criança" : "crianças"}. A família recebe o WhatsApp para escolher a devolutiva.`, "success");
      } else {
        const names = res.failed.map((f) => f.name).join(", ");
        toast(`${res.sent} de ${res.total} enviadas. Falta resolver: ${names}. Agende pela Agenda de Anamnese e Devolutiva.`, "info", undefined, 9000);
      }
      router.refresh();
    });
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 top-3 z-50 mx-auto max-w-md rounded-2xl border p-4 shadow-lg"
      style={{ background: "var(--color-surface)", borderColor: "var(--color-divider)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-ink">{readyBannerTitle(items.length)}</p>
        <button type="button" onClick={dismiss} aria-label="Fechar aviso" className="btn btn-secondary min-h-[44px] min-w-[44px] shrink-0">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm text-ink">
        {items.map((c) => (
          <li key={c.patientId}>{c.patientName}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={approveAll}
        disabled={pending}
        className="btn btn-primary mt-3 min-h-[44px] w-full gap-2 text-sm disabled:opacity-60"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
        {pending ? "Enviando WhatsApp..." : "OK para todas"}
      </button>
      <p className="mt-2 text-xs text-ink-faint">A família recebe 2 opções de data para a devolutiva.</p>
    </div>
  );
}
