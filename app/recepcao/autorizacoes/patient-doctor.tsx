"use client";

import { useEffect, useState, useTransition } from "react";
import { getPatientDoctor, setPatientDoctor, type RobotProfessionalOption } from "./actions";

const EMPTY = { name: "", council: "CRM", register: "", uf: "PA", cbo: "" };

function describe(p: RobotProfessionalOption): string {
  return `${p.name} — ${p.council} ${p.register}${p.uf ? `/${p.uf}` : ""}`;
}

/**
 * Médico solicitante do paciente no painel de Autorizações. Definido uma vez,
 * vem pronto em todo pedido do robô (inclusive o primeiro). Carrega ao abrir o paciente.
 */
export function PatientDoctor({ patientId }: { patientId: string }) {
  const [loaded, setLoaded] = useState<{ id: string | null; list: RobotProfessionalOption[]; available: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState<string>("novo");
  const [form, setForm] = useState(EMPTY);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let alive = true;
    getPatientDoctor(patientId).then((res) => {
      if (!alive) return;
      if (res.success) setLoaded({ id: res.professionalId, list: res.professionals, available: res.available });
      else setError(res.error);
    });
    return () => {
      alive = false;
    };
  }, [patientId]);

  if (!loaded && !error) {
    return <div role="status" aria-label="Carregando médico do paciente" className="skeleton-shimmer mt-3 h-11 rounded-lg" />;
  }
  if (!loaded) {
    return (
      <p role="alert" className="m-0 mt-3 text-sm font-semibold text-status-negative-text">
        {error}
      </p>
    );
  }
  // Banco sem a migration: o formulário do robô continua usando o médico do último pedido.
  if (!loaded.available) return null;

  const current = loaded.list.find((p) => p.id === loaded.id) ?? null;

  const startEdit = () => {
    setError(null);
    setPick(current?.id ?? loaded.list[0]?.id ?? "novo");
    setForm(EMPTY);
    setEditing(true);
  };

  const save = () => {
    setError(null);
    startTransition(async () => {
      const res = await setPatientDoctor(patientId, pick === "novo" ? { professional: form } : { professionalId: pick });
      if (!res.success) return setError(res.error);
      const fresh = await getPatientDoctor(patientId);
      if (fresh.success) setLoaded({ id: fresh.professionalId, list: fresh.professionals, available: fresh.available });
      setEditing(false);
    });
  };

  const field = (key: keyof typeof EMPTY, label: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
      {label}
      <input value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="input" {...extra} />
    </label>
  );

  return (
    <div className="mt-3 rounded-xl border border-paper-line bg-paper px-4 py-3">
      {!editing ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 min-w-0 text-[15px] text-ink">
            <span className="font-bold">Médico solicitante: </span>
            {current ? describe(current) : <span className="font-semibold text-status-negative-text">não definido</span>}
          </p>
          <button type="button" onClick={startEdit} className="min-h-11 rounded-lg px-3 text-sm font-bold text-ink underline-offset-2 hover:underline">
            {current ? "Trocar" : "Definir médico"}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Médico solicitante (vai em todos os pedidos do robô)
            <select value={pick} onChange={(e) => setPick(e.target.value)} className="input">
              {loaded.list.map((p) => (
                <option key={p.id} value={p.id}>
                  {describe(p)}
                </option>
              ))}
              <option value="novo">Outro médico…</option>
            </select>
          </label>
          {pick === "novo" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {field("name", "Nome do médico", { autoComplete: "off" })}
              {field("register", "Nº do conselho", { inputMode: "numeric" })}
              {field("council", "Conselho")}
              {field("uf", "UF", { maxLength: 2 })}
              {field("cbo", "CBO (6 dígitos)", { inputMode: "numeric", placeholder: "225112" })}
            </div>
          )}
          {error && (
            <p role="alert" className="m-0 text-sm font-semibold text-status-negative-text">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={save} disabled={isPending} className="btn btn-primary">
              {isPending ? "Salvando…" : "Salvar médico"}
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={isPending} className="btn btn-secondary">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
