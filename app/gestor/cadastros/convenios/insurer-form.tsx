"use client";

import { useState, useTransition } from "react";
import { createInsurer } from "./actions";
import { HealthPlanBadge } from "@/components/health-plan-badge";

// ui-exempt-start: paleta de dados: a cor escolhida é gravada no cadastro do convênio
const COLOR_OPTIONS = [
  { label: "Verde", value: "#16a34a" },
  { label: "Vermelho", value: "#dc2626" },
  { label: "Roxo", value: "#7c3aed" },
  { label: "Azul", value: "#2563eb" },
  { label: "Laranja", value: "#ea580c" },
  { label: "Teal", value: "#0d9488" },
  { label: "Cinza", value: "#64748b" },
];
// ui-exempt-end

export function InsurerForm() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#16a34a") // ui-exempt: cor padrão gravada no cadastro;

  return (
    <form
      className="flex flex-col gap-4 rounded-md border border-paper-line-strong bg-paper/60 p-5"
      action={(formData) => {
        setError(null);
        startTransition(async () => {
          const result = await createInsurer(formData);
          if (!result.success) {
            setError(result.error);
            return;
          }
          setName("");
          (document.getElementById("insurer-form") as HTMLFormElement)?.reset();
        });
      }}
      id="insurer-form"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="name">
            Nome do plano de saúde
          </label>
          <input
            id="name"
            name="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Unimed, Amazônia, IASEP..."
            className="input mt-1"
          />
        </div>

        <div className="sm:w-36">
          <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="ans_code">
            Código ANS
          </label>
          <input
            id="ans_code"
            name="ans_code"
            placeholder="Ex: 123456"
            className="input mt-1"
          />
        </div>

        <div className="sm:w-48">
          <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="badge_color">
            Cor da Pílula / Badge
          </label>
          <div className="mt-1 flex items-center gap-2">
            <select
              id="badge_color"
              name="badge_color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="input"
            >
              {COLOR_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="input w-9 cursor-pointer"
              title="Escolher cor personalizada"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="btn btn-primary btn-sm disabled:opacity-50"
        >
          {isPending ? "Salvando…" : "Adicionar Plano de Saúde"}
        </button>
      </div>

      {name && (
        <div className="flex items-center gap-2 text-xs text-ink-soft border-t border-paper-line pt-2">
          <span>Prévia visual da pílula ao lado do nome do paciente:</span>
          <HealthPlanBadge name={name} color={color} size="sm" />
        </div>
      )}

      {error && <p className="text-xs text-status-negative-text">{error}</p>}
    </form>
  );
}
