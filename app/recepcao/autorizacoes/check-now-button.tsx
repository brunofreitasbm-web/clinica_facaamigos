"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestOldGuideTiss, requestPlanCheckNow } from "./actions";

/**
 * "Conferir agora": pede ao robô para consultar no portal a resposta do plano (de um
 * paciente ou de todos), sem esperar a rodada de 30 min. A tela se atualiza sozinha por
 * alguns minutos para mostrar o resultado quando ele chegar.
 */
export function CheckNowButton({
  patientId,
  label,
  authorizationId,
  variant = "button",
}: {
  patientId: string | null;
  label: string;
  /** Guia antiga (sem robô): buscar a guia TISS dela no portal. */
  authorizationId?: string;
  variant?: "button" | "link";
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  const ask = () => {
    setMessage(null);
    startTransition(async () => {
      const res = authorizationId ? await requestOldGuideTiss(authorizationId) : await requestPlanCheckNow(patientId);
      if (!res.success) return setMessage({ ok: false, text: res.error });
      if (res.count === 0) return setMessage({ ok: true, text: "Nenhuma guia enviada para conferir." });
      setMessage({ ok: true, text: `Pedido ao robô: ${res.count === 1 ? "1 guia" : `${res.count} guias`} em até 1 minuto. A tela se atualiza sozinha.` });
      // Atualiza a cada 20 s por 4 min: a resposta aparece assim que o robô termina.
      if (timer.current) clearInterval(timer.current);
      let left = 12;
      timer.current = setInterval(() => {
        router.refresh();
        if (--left <= 0 && timer.current) clearInterval(timer.current);
      }, 20_000);
    });
  };

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={ask}
        disabled={isPending}
        className={variant === "link" ? "min-h-11 w-fit text-sm font-bold text-ink underline-offset-2 hover:underline" : "btn btn-secondary w-fit"}
      >
        {isPending ? "Pedindo…" : label}
      </button>
      {message && (
        <p role="status" className={`m-0 text-sm ${message.ok ? "text-ink-soft" : "font-semibold text-status-negative-text"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
