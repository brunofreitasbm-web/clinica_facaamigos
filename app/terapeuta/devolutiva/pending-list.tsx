"use client";

import { useRef, useState, useTransition } from "react";
import { ChevronRight, X } from "lucide-react";
import { AvailabilityPicker } from "@/components/availability-picker";
import type { FamilyDay, FamilyShift } from "@/lib/devolutiva-availability-pure";
import { DEVOLUTIVA_CHECKLIST } from "@/lib/devolutiva-checklist-pure";
import { saveDevolutiva } from "./actions";
import type { PendingDevolutiva } from "./pending";

const CONNECTION_ERROR = "Sem resposta do servidor. Verifique a internet e tente de novo.";
const fmtDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

/** Lista de pendências + um único painel lateral. Salvar tira a criança da lista na hora. */
export function PendingList({ rows }: { rows: PendingDevolutiva[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<PendingDevolutiva | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [days, setDays] = useState<FamilyDay[]>([]);
  const [shifts, setShifts] = useState<FamilyShift[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = (r: PendingDevolutiva) => {
    setSelected(r);
    setDays([]);
    setShifts([]);
    setChecked(new Set());
    setError(null);
    dialog.current?.showModal();
  };

  const save = () => {
    if (!selected || pending) return;
    const missing = DEVOLUTIVA_CHECKLIST.find((i) => !checked.has(i.key));
    if (missing) return setError(`Falta marcar: ${missing.label}.`);
    if (days.length === 0) return setError("Marque ao menos um dia da semana.");
    if (shifts.length === 0) return setError("Marque ao menos um turno.");
    setError(null);
    const target = selected;
    startTransition(async () => {
      const res = await saveDevolutiva(target.patientId, days, shifts, [...checked]).catch(() => ({ success: false as const, error: CONNECTION_ERROR }));
      if (!res.success) return setError(res.error);
      setSaved((s) => new Set(s).add(target.patientId));
      dialog.current?.close();
    });
  };

  const visible = rows.filter((r) => !saved.has(r.patientId));
  if (visible.length === 0 && !selected) return null;

  return (
    <>
      <ul className="m-0 flex list-none flex-col p-0">
        {visible.map((r) => (
          <li key={r.patientId}>
            <button /* ui-exempt: linha de lista clicável */
              type="button"
              onClick={() => open(r)}
              className="flex min-h-[56px] w-full items-center gap-3 border-0 border-b bg-transparent py-3 text-left text-base"
              style={{ borderBottom: "1px solid var(--color-divider)" }}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">{r.patientName}</span>
                <span className="block text-sm text-ink-faint">Avaliação concluída em {fmtDate.format(new Date(r.concludedAt))}</span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      <dialog ref={dialog} className="m-0 ml-auto h-full max-h-none w-full max-w-md p-0" aria-labelledby="devolutiva-titulo">
        <div className="flex h-full flex-col gap-5 overflow-y-auto p-5">
          <header className="flex items-start justify-between gap-3">
            <div>
              <h2 id="devolutiva-titulo" className="m-0 text-lg font-semibold text-ink">Devolutiva</h2>
              <p className="m-0 text-sm text-ink-soft">{selected?.patientName}</p>
            </div>
            <button type="button" className="btn btn-secondary min-h-[44px] min-w-[44px]" onClick={() => dialog.current?.close()} aria-label="Fechar">
              <X size={18} aria-hidden />
            </button>
          </header>

          {["Informar aos pais", "Coletar dos pais"].map((group) => (
            <fieldset key={group} className="m-0 flex flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-base font-semibold text-ink">{group}</legend>
              {DEVOLUTIVA_CHECKLIST.filter((i) => i.group === group).map((i) => (
                <label key={i.key} className="flex min-h-[44px] items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    checked={checked.has(i.key)}
                    onChange={(e) =>
                      setChecked((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(i.key);
                        else next.delete(i.key);
                        return next;
                      })
                    }
                  />
                  {i.label}
                </label>
              ))}
            </fieldset>
          ))}

          <section aria-labelledby="disp-titulo" className="flex flex-col gap-3">
            <h3 id="disp-titulo" className="m-0 text-base font-semibold text-ink">Quando a família pode trazer a criança?</h3>
            <AvailabilityPicker days={days} shifts={shifts} onDays={setDays} onShifts={setShifts} />
          </section>

          {error && (
            <p role="alert" className="m-0 text-sm font-semibold" style={{ color: "var(--color-status-negative-text)" }}>
              {error}
            </p>
          )}

          <button type="button" className="btn btn-primary mt-auto min-h-[48px]" onClick={save} disabled={pending} aria-busy={pending}>
            {pending ? "Salvando…" : "Salvar devolutiva"}
          </button>
        </div>
      </dialog>
    </>
  );
}
