"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { prepareRenewals } from "./actions";

/**
 * "Preparar renovações": monta o pedido "ainda não enviado" das guias que estão acabando,
 * com as mesmas terapias e sessões. Depois é só conferir e enviar pelo robô em cada paciente.
 */
export function PrepareRenewalsButton({ patientIds, label, onDone }: { patientIds: string[] | null; label: string; onDone?: () => void }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const run = () => {
    setMessage(null);
    startTransition(async () => {
      const res = await prepareRenewals(patientIds);
      if (!res.success) return setMessage({ ok: false, text: res.error });
      if (res.prepared === 0) return setMessage({ ok: true, text: "Nada a preparar: as renovações já foram pedidas." });
      setMessage({
        ok: true,
        text:
          patientIds && patientIds.length === 1
            ? "Renovação preparada. Confira o pedido abaixo e envie pelo robô."
            : `${res.prepared} renovações preparadas em ${res.patients} pacientes. Abra cada um, confira e envie pelo robô.`,
      });
      onDone?.();
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={run} disabled={isPending} className="btn btn-secondary w-fit">
        {isPending ? "Preparando…" : label}
      </button>
      {message && (
        <p role="status" className={`m-0 text-sm ${message.ok ? "text-ink-soft" : "font-semibold text-status-negative-text"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
