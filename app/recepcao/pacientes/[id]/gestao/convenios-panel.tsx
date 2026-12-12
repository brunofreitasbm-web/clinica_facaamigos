"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { addPatientInsurance, deletePatientInsurance, updatePatientInsurance, updatePrivateSpecialties } from "./actions";
import { SpecialtyChips, type SpecialtyOption } from "@/components/specialty-chips";

export type ConvenioRow = {
  id: string;
  insurerId: string;
  insurerName: string;
  planName: string | null;
  cardNumber: string | null;
  /** Preenchido só na linha particular. */
  particular?: { options: SpecialtyOption[]; selected: string[] };
};

export type InsurerOption = { id: string; name: string };

function ConvenioForm({
  insurers,
  defaultValues,
  onCancel,
  onSubmit,
  submitLabel,
  allowParticular,
}: {
  insurers: InsurerOption[];
  defaultValues?: { insurerId: string; planName: string | null; cardNumber: string | null };
  onCancel: () => void;
  onSubmit: (formData: FormData) => Promise<{ success: true } | { success: false; error: string }>;
  submitLabel: string;
  allowParticular?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-paper-line-strong bg-paper px-4 py-3"
      action={(formData) => {
        setError(null);
        startTransition(async () => {
          const result = await onSubmit(formData);
          if (!result.success) setError(result.error);
        });
      }}
    >
      <select name="insurer_id" required defaultValue={defaultValues?.insurerId ?? ""} className="input">
        <option value="">Plano de Saúde</option>
        {allowParticular && <option value="particular">Particular</option>}
        {insurers.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      <input
        name="plan_name"
        placeholder="Plano (ex.: cooperativa de trabalho médico)"
        defaultValue={defaultValues?.planName ?? ""}
        className="input"
      />
      <input
        name="card_number"
        placeholder="Número da carteirinha"
        defaultValue={defaultValues?.cardNumber ?? ""}
        className="input"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={isPending} className="btn btn-primary text-xs">
          {isPending ? "Salvando…" : submitLabel}
        </button>
        <button type="button" className="btn btn-ghost text-xs" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      {error && <p className="text-xs text-status-negative-text">{error}</p>}
    </form>
  );
}

function ParticularCard({ patientId, convenio }: { patientId: string; convenio: ConvenioRow }) {
  const { options, selected } = convenio.particular!;
  const [values, setValues] = useState(selected);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-2 rounded-md border border-paper-line-strong bg-paper px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          Particular
        </h6>
        <button
          type="button"
          disabled={isPending}
          className="btn btn-link text-status-negative-text"
          onClick={() => {
            if (confirm("Remover a marcação de particular deste paciente?")) {
              startTransition(async () => {
                const result = await deletePatientInsurance(patientId, convenio.id);
                if (!result.success) setMessage(result.error);
              });
            }
          }}
        >
          Remover
        </button>
      </div>
      <SpecialtyChips options={options} selected={values} onChange={setValues} />
      <button
        type="button"
        disabled={isPending}
        className="btn btn-secondary self-start text-xs"
        onClick={() =>
          startTransition(async () => {
            const result = await updatePrivateSpecialties(patientId, values);
            setMessage(result.success ? "Salvo." : result.error);
          })
        }
      >
        {isPending ? "Salvando…" : "Salvar especialidades"}
      </button>
      {message && (
        <p role="status" className="text-xs text-ink-soft">
          {message}
        </p>
      )}
    </div>
  );
}

function ConvenioCard({
  patientId,
  convenio,
  insurers,
}: {
  patientId: string;
  convenio: ConvenioRow;
  insurers: InsurerOption[];
}) {
  const [editing, setEditing] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (editing) {
    return (
      <ConvenioForm
        insurers={insurers}
        defaultValues={{ insurerId: convenio.insurerId, planName: convenio.planName, cardNumber: convenio.cardNumber }}
        submitLabel="Salvar"
        onCancel={() => setEditing(false)}
        onSubmit={async (formData) => {
          const result = await updatePatientInsurance(patientId, convenio.id, formData);
          if (result.success) setEditing(false);
          return result;
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-paper-line-strong bg-paper px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          {convenio.insurerName}
        </h6>
        <div className="flex items-center">
          <button
            type="button"
            aria-label="Editar plano de saúde"
            className="btn btn-link"
            onClick={() => setEditing(true)}
          >
            Editar
          </button>
          <button
            type="button"
            aria-label="Remover plano de saúde"
            disabled={isPending}
            className="btn btn-link ml-3 text-status-negative-text"
            onClick={() => {
              if (confirm(`Remover o plano de saúde ${convenio.insurerName} deste paciente?`)) {
                startTransition(() => { deletePatientInsurance(patientId, convenio.id); });
              }
            }}
          >
            Remover
          </button>
        </div>
      </div>
      {convenio.planName && (
        <div className="text-sm">
          <span className="font-semibold">Plano</span>{" "}
          <span className="text-ink-soft">{convenio.planName}</span>
        </div>
      )}
      {convenio.cardNumber && (
        <div className="text-sm">
          <span className="font-semibold">Número da Carteirinha</span>{" "}
          <span className="text-ink-soft">{convenio.cardNumber}</span>
        </div>
      )}
    </div>
  );
}

export function ConveniosPanel({
  patientId,
  convenios,
  insurers,
}: {
  patientId: string;
  convenios: ConvenioRow[];
  insurers: InsurerOption[];
}) {
  const [adding, setAdding] = useState(false);

  return (
    <div className="card max-w-[520px]">
      <div className="flex items-center justify-between">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0">
          Planos de Saúde
        </h6>
        {!adding && (
          <button type="button" className="btn btn-secondary text-xs" onClick={() => setAdding(true)}>
            <Plus size={14} />
            Adicionar Plano de Saúde
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        {adding && (
          <ConvenioForm
            insurers={insurers}
            submitLabel="Adicionar"
            allowParticular={!convenios.some((c) => c.particular)}
            onCancel={() => setAdding(false)}
            onSubmit={async (formData) => {
              const result = await addPatientInsurance(patientId, formData);
              if (result.success) setAdding(false);
              return result;
            }}
          />
        )}

        {convenios.map((c) =>
          c.particular ? (
            <ParticularCard key={c.id} patientId={patientId} convenio={c} />
          ) : (
            <ConvenioCard key={c.id} patientId={patientId} convenio={c} insurers={insurers} />
          ),
        )}

        {convenios.length === 0 && !adding && (
          <p className="text-sm text-ink-faint">Plano não informado. Adicione o convênio ou escolha Particular.</p>
        )}
      </div>
    </div>
  );
}
