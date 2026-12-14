"use client";

import { useState, useTransition } from "react";
import { loadDefaultProasaCatalogAction } from "./actions";

export function LoadDefaultProasaButton({ insurerId }: { insurerId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={isPending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await loadDefaultProasaCatalogAction(insurerId);
            if (!result.success) {
              setError(result.error);
            }
          });
        }}
        className="btn btn-primary btn-sm disabled:opacity-50"
      >
        {isPending ? "Carregando tabela..." : "⚡ Carregar Tabela de Preços do Contrato PROASA (21 Procedimentos)"}
      </button>
      {error && <p className="text-xs text-status-negative-text">{error}</p>}
    </div>
  );
}
