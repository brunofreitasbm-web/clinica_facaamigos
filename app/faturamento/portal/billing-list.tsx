"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BillingGuide } from "@/lib/portal-billing-pure";
import { cancelPortalBilling, requestPortalBilling } from "./actions";

const PORTAL_DETALHES = "https://portalconectasaude.com.br/Guias/SpSadtCobranca/Detalhes?id=";

/** "25/11/2026, 26/11/2026" → "25, 26 e 27/11". */
function datesLabel(dates: string[]): string {
  if (dates.length === 0) return "";
  const days = dates.map((d) => d.slice(0, 5));
  const sameMonth = days.every((d) => d.slice(3) === days[0].slice(3));
  const list = sameMonth ? days.map((d, i) => (i === days.length - 1 ? d : d.slice(0, 2))) : days;
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} e ${list.at(-1)}`;
}

export function BillingList({ month, guides, agentOnline }: { month: string; guides: BillingGuide[]; agentOnline: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "erro"; text: string } | null>(null);
  const ready = guides.filter((g) => g.state.kind === "pronta");
  const working = guides.some((g) => g.state.kind === "no_robo");

  // Enquanto o robô trabalha, a lista se atualiza sozinha.
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [working, router]);

  const run = (mode: "simular" | "autorizar", ids?: string[]) => {
    setNotice(null);
    setBusyId(ids?.[0] ?? "todas");
    startTransition(async () => {
      const res = await requestPortalBilling(month, mode, ids);
      setBusyId(null);
      if (!res.success) {
        setNotice({ tone: "erro", text: res.error });
        return;
      }
      const what = res.queued === 1 ? "1 guia foi" : `${res.queued} guias foram`;
      setNotice({ tone: "ok", text: mode === "simular" ? `Simulação na fila: o robô preenche e para no Resumo, sem salvar.` : `${what} para a fila do robô.` });
      router.refresh();
    });
  };

  const cancel = (jobId: string) => {
    setNotice(null);
    setBusyId(jobId);
    startTransition(async () => {
      const res = await cancelPortalBilling(jobId);
      setBusyId(null);
      if (!res.success) setNotice({ tone: "erro", text: res.error });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {!agentOnline && (
        <p role="status" className="m-0 rounded-2xl border border-status-negative-text bg-white px-4 py-3 text-sm font-semibold text-status-negative-text">
          Robô desligado: ligue o robô no computador da clínica para ele fazer as cobranças.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-base text-ink-soft">
          {ready.length === 0
            ? "Nenhuma guia pronta para cobrar neste mês."
            : `${ready.length} ${ready.length === 1 ? "guia pronta" : "guias prontas"} para o robô cobrar no portal.`}
        </p>
        {ready.length > 0 && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run("autorizar")}>
            {busyId === "todas" ? "Pondo na fila…" : `Cobrar ${ready.length === 1 ? "1 guia" : `${ready.length} guias`} pelo robô`}
          </button>
        )}
      </div>

      {notice && (
        <p role="status" className={`m-0 text-sm font-semibold ${notice.tone === "erro" ? "text-status-negative-text" : "text-status-positive-text"}`}>
          {notice.text}
        </p>
      )}

      {guides.length === 0 ? (
        <p className="m-0 rounded-2xl border border-paper-line-strong bg-white px-5 py-8 text-base text-ink-soft">
          Nenhuma sessão realizada em guia do IASEP neste mês.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl border border-paper-line-strong bg-white p-0">
          {guides.map((g) => {
            const job = g.lastJob;
            const lastNote =
              job && (job.status === "erro" || job.status === "simulado") && g.state.kind !== "cobrada" && g.state.kind !== "no_robo"
                ? job.status === "simulado"
                  ? `Simulação: ${job.message ?? "preencheu tudo e parou no Resumo."}`
                  : `Última tentativa: ${job.error ?? "o robô não conseguiu terminar."}`
                : null;
            return (
              <li key={g.authorizationId} className="flex flex-wrap items-start justify-between gap-3 border-b border-paper-line px-5 py-4 last:border-b-0">
                <div className="min-w-0 flex-[1_1_320px]">
                  <p className="m-0 truncate text-[17px] font-extrabold text-ink">{g.patientName}</p>
                  <p className="m-0 mt-0.5 text-sm text-ink-soft">
                    {g.guideNumber ? `Guia ${g.guideNumber}` : "Guia sem número"}
                    {g.sessions.length > 0 && ` · ${g.sessions.length} ${g.sessions.length === 1 ? "sessão" : "sessões"}: ${datesLabel(g.sessions.map((s) => s.date))}`}
                    {g.professionals.length > 0 && ` · ${g.professionals.map((p) => p.name.split(" ")[0]).join(", ")}`}
                  </p>
                  {g.state.kind === "bloqueada" && <p className="m-0 mt-1 text-sm font-semibold text-status-pending-text">{g.state.text}</p>}
                  {g.state.kind === "conferir" && <p className="m-0 mt-1 text-sm font-semibold text-status-negative-text">{g.state.text}</p>}
                  {lastNote && (
                    <p className={`m-0 mt-1 text-sm ${job?.status === "erro" ? "text-status-negative-text" : "text-ink-soft"}`}>{lastNote}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {g.state.kind === "pronta" && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={pending}
                      onClick={() => run("simular", [g.authorizationId])}
                      title="Preenche no portal e para no Resumo, sem salvar"
                    >
                      {busyId === g.authorizationId ? "Pondo na fila…" : "Simular"}
                    </button>
                  )}
                  {g.state.kind === "no_robo" && (
                    <>
                      <span className="text-sm font-semibold text-ink">{g.state.text}…</span>
                      {job?.status === "na_fila" && (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => cancel(job.id)}>
                          {busyId === job.id ? "Cancelando…" : "Tirar da fila"}
                        </button>
                      )}
                    </>
                  )}
                  {g.state.kind === "cobrada" && (
                    <span className="text-sm font-semibold text-status-positive-text">
                      Cobrada{g.state.billingGuideNumber ? ` · guia ${g.state.billingGuideNumber}` : ""}
                      {g.state.portalId && (
                        <>
                          {" · "}
                          <a href={`${PORTAL_DETALHES}${g.state.portalId}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                            abrir no portal
                          </a>
                        </>
                      )}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
