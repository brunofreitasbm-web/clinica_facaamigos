"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BillingTherapistOption } from "@/lib/portal-billing";
import { BILLING_THERAPIES, type BillingSigner, type TypedProfessional } from "@/lib/portal-billing-pure";
import { requestManualBilling } from "./actions";

const STORE_KEY = "cobranca-portal.assinantes";
const STORE_EVENT = "cobranca-portal-assinantes";
const TYPE = "__digitar";

type Stored = Record<string, { crmId?: string; typed?: TypedProfessional; none?: boolean }>;

function readStored(): string {
  try {
    return window.localStorage.getItem(STORE_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORE_EVENT, onChange);
  };
}

function writeStored(next: Stored): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    // navegador sem armazenamento: vale só enquanto a tela estiver aberta
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}

/**
 * Cobrança pelo número das guias impressas. Quem assina no portal é o supervisor de cada terapia
 * (definido uma vez e guardado neste navegador); o robô escolhe o de cada sessão pela terapia dela.
 */
export function ManualBilling({ therapists }: { therapists: BillingTherapistOption[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"simular" | "autorizar" | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<{ number: string; text: string }[]>([]);
  const [editing, setEditing] = useState(false);

  const complete = therapists.filter((t) => !t.missing);
  const raw = useSyncExternalStore(subscribe, readStored, () => "{}");
  const stored = useMemo<Stored>(() => {
    try {
      const v = JSON.parse(raw) as Stored;
      return v && typeof v === "object" ? v : {};
    } catch {
      return {};
    }
  }, [raw]);

  // Sem escolha guardada: o único supervisor do CRM com cadastro completo daquela terapia.
  const effective = (therapy: string): Stored[string] | null => {
    const s = stored[therapy];
    if (s?.none) return null;
    if (s?.crmId || s?.typed) return s;
    const only = complete.filter((t) => t.therapy === therapy);
    return only.length === 1 ? { crmId: only[0].id } : null;
  };
  const nameOf = (s: Stored[string] | null) =>
    s?.typed ? s.typed.name.trim() || "nome a preencher" : s?.crmId ? (therapists.find((t) => t.id === s.crmId)?.name ?? "") : "";
  const signers: BillingSigner[] = BILLING_THERAPIES.flatMap((t) => {
    const s = effective(t.value);
    if (!s) return [];
    return [{ therapy: t.value, crmId: s.crmId ?? null, typed: s.typed ?? null }];
  });
  const summary = BILLING_THERAPIES.map((t) => ({ label: t.label, name: nameOf(effective(t.value)) })).filter((x) => x.name);
  const showEditor = editing || summary.length === 0;

  const setTherapy = (therapy: string, value: Stored[string]) => writeStored({ ...stored, [therapy]: value });

  const send = (mode: "simular" | "autorizar") => {
    setOk(null);
    setError(null);
    setProblems([]);
    setBusy(mode);
    startTransition(async () => {
      const res = await requestManualBilling(text, signers, mode);
      setBusy(null);
      if (!res.success) {
        setError(res.error);
        return;
      }
      if (res.queued > 0) {
        const what = res.queued === 1 ? "1 guia foi" : `${res.queued} guias foram`;
        setOk(mode === "simular" ? `${what} para a fila em simulação: o robô para no Resumo, sem salvar.` : `${what} para a fila do robô.`);
        setEditing(false);
        router.refresh();
      }
      setProblems(res.problems);
      // No campo ficam só os números que não foram, para corrigir e mandar de novo.
      setText(res.problems.map((p) => p.number).join("\n"));
    });
  };

  return (
    <section aria-label="Cobrar pelo número da guia" className="flex flex-col gap-3 rounded-2xl border border-paper-line-strong bg-white p-5">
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

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold text-ink">Quem assina no portal:</span>
          {summary.length > 0 ? (
            <span className="text-ink">{summary.map((s) => `${s.label} — ${s.name}`).join(" · ")}</span>
          ) : (
            <span className="font-semibold text-status-pending-text">defina o supervisor de cada terapia</span>
          )}
          {summary.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing((v) => !v)} aria-expanded={showEditor}>
              {showEditor ? "Fechar" : "Alterar"}
            </button>
          )}
        </div>

        {showEditor && (
          <div className="flex flex-col gap-3 rounded-xl border border-paper-line p-4">
            {BILLING_THERAPIES.map((t) => {
              const s = effective(t.value);
              const value = s?.typed ? TYPE : (s?.crmId ?? "");
              const typed = s?.typed ?? { name: "", council: "", cpf: "", therapy: t.value };
              const options = [...complete].sort((a, b) => Number(b.therapy === t.value) - Number(a.therapy === t.value) || a.name.localeCompare(b.name, "pt-BR"));
              return (
                <div key={t.value} className="grid items-end gap-2 md:grid-cols-[150px_minmax(0,1.3fr)_minmax(0,2fr)]">
                  <span className="pb-2 text-sm font-semibold text-ink">{t.label}</span>
                  <select
                    className="input"
                    aria-label={`Quem assina ${t.label}`}
                    value={value}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "") setTherapy(t.value, { none: true });
                      else if (v === TYPE) setTherapy(t.value, { typed: { ...typed, therapy: t.value } });
                      else setTherapy(t.value, { crmId: v });
                    }}
                  >
                    <option value="">Ninguém</option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                    <option value={TYPE}>Digitar os dados</option>
                  </select>
                  {value === TYPE ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        className="input"
                        aria-label={`Nome de quem assina ${t.label}`}
                        placeholder="Nome, como no portal"
                        value={typed.name}
                        onChange={(e) => setTherapy(t.value, { typed: { ...typed, name: e.target.value } })}
                      />
                      <input
                        className="input"
                        aria-label={`Conselho e número de quem assina ${t.label}`}
                        placeholder="Ex.: CRP-PA 1234567"
                        value={typed.council}
                        onChange={(e) => setTherapy(t.value, { typed: { ...typed, council: e.target.value } })}
                      />
                      <input
                        className="input"
                        aria-label={`CPF de quem assina ${t.label}`}
                        placeholder="CPF"
                        inputMode="numeric"
                        value={typed.cpf}
                        onChange={(e) => setTherapy(t.value, { typed: { ...typed, cpf: e.target.value } })}
                      />
                    </div>
                  ) : (
                    <span />
                  )}
                </div>
              );
            })}
            <p className="m-0 text-xs text-ink-soft">Fica guardado neste computador. O robô usa o supervisor da terapia de cada sessão.</p>
          </div>
        )}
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
