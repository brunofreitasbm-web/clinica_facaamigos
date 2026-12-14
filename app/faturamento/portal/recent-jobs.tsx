"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BillingRecentJob } from "@/lib/portal-billing";
import { cancelPortalBilling } from "./actions";

const PORTAL_DETALHES = "https://portalconectasaude.com.br/Guias/SpSadtCobranca/Detalhes?id=";
const OPEN = new Set(["na_fila", "em_andamento", "aguardando_confirmacao", "confirmado"]);

function when(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Belem" });
}

/** Últimos pedidos de cobrança ao robô, com o resultado de cada um. Atualiza sozinha enquanto o robô trabalha. */
export function RecentJobs({ jobs, alsoWorking }: { jobs: BillingRecentJob[]; alsoWorking: boolean }) {
  const router = useRouter();
  const working = alsoWorking || jobs.some((j) => OPEN.has(j.status));
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancel = (id: string) => {
    setError(null);
    setBusyId(id);
    startTransition(async () => {
      const res = await cancelPortalBilling(id);
      setBusyId(null);
      if (!res.success) setError(res.error);
      router.refresh();
    });
  };
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [working, router]);

  if (jobs.length === 0) return null;
  return (
    <section aria-label="Pedidos ao robô" className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-bold text-ink">Pedidos ao robô</h2>
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-status-negative-text">
          {error}
        </p>
      )}
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl border border-paper-line-strong bg-white p-0">
        {jobs.map((j) => {
          const sim = j.mode === "simular";
          let tone = "text-ink";
          let label: string;
          if (OPEN.has(j.status)) label = j.status === "na_fila" ? "Na fila" : "Robô cobrando no portal…";
          else if (j.status === "enviado") {
            tone = "text-status-positive-text";
            label = `Cobrada${j.billingGuideNumber ? ` · guia ${j.billingGuideNumber}` : ""}`;
          } else if (j.status === "simulado") {
            tone = "text-status-positive-text";
            label = `Simulação ok: ${j.text ?? "parou no Resumo, sem salvar."}`;
          } else if (j.status === "verificar") {
            tone = "text-status-negative-text";
            label = `Conferir no portal: ${j.text ?? "o robô clicou em Salvar mas não leu a resposta."}`;
          } else if (j.status === "cancelado") {
            tone = "text-ink-soft";
            label = "Cancelado";
          } else {
            tone = "text-status-negative-text";
            label = `Não cobrou: ${j.text ?? "o robô não conseguiu terminar."}`;
          }
          return (
            <li key={j.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-paper-line px-5 py-3 last:border-b-0">
              <span className="min-w-0 text-sm text-ink">
                <span className="font-bold">Guia {j.number ?? "?"}</span>
                {j.patientName ? ` · ${j.patientName}` : ""}
                {j.professionalName ? ` · ${j.professionalName}` : ""}
                {sim ? " · simulação" : ""}
                <span className="text-ink-soft"> · {when(j.requestedAt)}</span>
              </span>
              <span className={`text-sm font-semibold ${tone}`}>
                {label}
                {j.status === "na_fila" && (
                  <button type="button" className="btn btn-ghost btn-sm ml-2" disabled={pending} onClick={() => cancel(j.id)}>
                    {busyId === j.id ? "Tirando…" : "Tirar da fila"}
                  </button>
                )}
                {j.status === "enviado" && j.portalId && (
                  <>
                    {" · "}
                    <a href={`${PORTAL_DETALHES}${j.portalId}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      abrir no portal
                    </a>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
