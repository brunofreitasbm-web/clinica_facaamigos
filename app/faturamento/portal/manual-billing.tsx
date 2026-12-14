"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BillingTherapistOption } from "@/lib/portal-billing";
import { requestManualBilling } from "./actions";

/**
 * Cobrança pelo número das guias impressas: digita os números, (opcional) escolhe quem atendeu e
 * o robô cobra no portal as sessões executadas de cada guia.
 */
export function ManualBilling({ therapists }: { therapists: BillingTherapistOption[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [professionalId, setProfessionalId] = useState("");
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"simular" | "autorizar" | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<{ number: string; text: string }[]>([]);

  const send = (mode: "simular" | "autorizar") => {
    setOk(null);
    setError(null);
    setProblems([]);
    setBusy(mode);
    startTransition(async () => {
      const res = await requestManualBilling(text, professionalId, mode);
      setBusy(null);
      if (!res.success) {
        setError(res.error);
        return;
      }
      if (res.queued > 0) {
        const what = res.queued === 1 ? "1 guia foi" : `${res.queued} guias foram`;
        setOk(mode === "simular" ? `${what} para a fila em simulação: o robô para no Resumo, sem salvar.` : `${what} para a fila do robô.`);
        router.refresh();
      }
      setProblems(res.problems);
      // No campo ficam só os números que não foram, para corrigir e mandar de novo.
      setText(res.problems.map((p) => p.number).join("\n"));
    });
  };

  return (
    <section aria-label="Cobrar pelo número da guia" className="flex flex-col gap-3 rounded-2xl border border-paper-line-strong bg-white p-5">
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Números das guias
          <textarea
            className="input min-h-[92px] font-normal"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Um número por linha, como está na guia impressa"
            inputMode="numeric"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Profissional
          <select className="input font-normal" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
            <option value="">Quem atendeu (pelo CRM)</option>
            {therapists.map((t) => (
              <option key={t.id} value={t.id} disabled={Boolean(t.missing)}>
                {t.name}
                {t.missing ? " (cadastro incompleto)" : ""}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-ink-soft">Escolha quando todas as guias forem da mesma pessoa ou a guia ainda não estiver no CRM.</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => send("simular")}>
          {busy === "simular" ? "Pondo na fila…" : "Simular"}
        </button>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => send("autorizar")}>
          {busy === "autorizar" ? "Pondo na fila…" : "Cobrar pelo robô"}
        </button>
      </div>

      {ok && (
        <p role="status" className="m-0 text-sm font-semibold text-status-positive-text">
          {ok}
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-status-negative-text">
          {error}
        </p>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-status-negative-text">
          {problems.map((p) => (
            <li key={p.number}>
              <span className="font-semibold">Guia {p.number}:</span> {p.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
