"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { saveLocation, setLocationActive, updateLocation } from "./actions";
import { useAction } from "./use-action";

export type LocationRow = { id: string; name: string; place_hint: string | null; active: boolean };

function LocationForm({
  initial,
  submitLabel,
  onSubmit,
  onDone,
}: {
  initial?: LocationRow;
  submitLabel: string;
  onSubmit: (name: string, placeHint: string) => ReturnType<typeof saveLocation>;
  onDone?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [hint, setHint] = useState(initial?.place_hint ?? "");
  const { pending, error, run } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => onSubmit(name, hint),
          () => {
            setName("");
            setHint("");
            onDone?.();
          },
        );
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
        Nome do local
        <input className="input" value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
        Ponto de referência (vai na mensagem para a família; opcional)
        <input className="input" value={hint} maxLength={160} onChange={(e) => setHint(e.target.value)} />
      </label>
      {error && (
        <p role="alert" className="text-xs" style={{ color: "var(--status-falta)" }}>
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending || !name.trim()}>
          {pending ? "Salvando…" : submitLabel}
        </button>
        {onDone && (
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

function LocationLine({ location }: { location: LocationRow }) {
  const [editing, setEditing] = useState(false);
  const { pending, error, run } = useAction();
  if (editing) {
    return (
      <li className="py-3">
        <LocationForm
          initial={location}
          submitLabel="Salvar alterações"
          onSubmit={(n, h) => updateLocation(location.id, n, h)}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0">
        <div className="text-sm font-semibold">
          {location.name}
          {!location.active && <span className="font-normal text-ink-faint"> · desativado</span>}
        </div>
        {location.place_hint && <div className="text-xs text-ink-faint">{location.place_hint}</div>}
        {error && (
          <p role="alert" className="text-xs" style={{ color: "var(--status-falta)" }}>
            {error}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
          Editar
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={pending}
          onClick={() => run(() => setLocationActive(location.id, !location.active))}
        >
          {location.active ? "Desativar" : "Reativar"}
        </button>
      </div>
    </li>
  );
}

export function LocationsPanel({ locations }: { locations: LocationRow[] }) {
  const [adding, setAdding] = useState(locations.length === 0);
  return (
    <div className="flex flex-col gap-3">
      {locations.length === 0 && (
        <p className="text-sm text-ink-faint">Cadastre onde as avaliações acontecem. Sem local, não dá para agendar.</p>
      )}
      <ul className="m-0 flex list-none flex-col divide-y p-0" style={{ borderColor: "var(--color-neutral-200)" }}>
        {locations.map((l) => (
          <LocationLine key={l.id} location={l} />
        ))}
      </ul>
      {adding ? (
        <LocationForm
          submitLabel="Salvar local"
          onSubmit={saveLocation}
          onDone={locations.length > 0 ? () => setAdding(false) : undefined}
        />
      ) : (
        <div>
          <button type="button" className="btn btn-primary flex items-center gap-2" onClick={() => setAdding(true)}>
            <Plus size={16} /> Adicionar local
          </button>
        </div>
      )}
    </div>
  );
}
