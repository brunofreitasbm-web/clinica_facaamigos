"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { carregarPendenciasAction } from "./pendencias-actions";
import { useSupervisaoTab } from "./supervisao-tab-context";
import { CobrarHojePanel } from "./cobrar-hoje-panel";
import { PendenciasPanel } from "./pendencias-panel";

/** Aba Pendências: busca os dados na primeira abertura e guarda no contexto (trocar de aba não refaz a consulta). */
export function PendenciasTab() {
  const { pendencias, setPendencias, setCounts } = useSupervisaoTab();
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, start] = useTransition();

  const carregar = useCallback(() => {
    setErro(null);
    start(async () => {
      const r = await carregarPendenciasAction();
      if (!r.success) return setErro(r.error);
      setPendencias({ items: r.items, cobranca: r.cobranca });
      setCounts((prev) => ({ ...prev, pendencias: r.items.length + r.cobranca.length }));
    });
  }, [setPendencias, setCounts]);

  useEffect(() => {
    if (!pendencias) carregar();
  }, [pendencias, carregar]);

  if (erro) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 text-sm">
        <p>{erro}</p>
        <button type="button" className="btn btn-primary" onClick={carregar} disabled={carregando}>
          {carregando ? "Carregando…" : "Tentar de novo"}
        </button>
      </div>
    );
  }

  if (!pendencias) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-live="polite">
        <span className="sr-only">Carregando pendências…</span>
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="h-12 animate-pulse rounded-md" style={{ background: "var(--color-divider)" }} />
        ))}
      </div>
    );
  }

  return (
    <>
      <CobrarHojePanel itens={pendencias.cobranca} />
      <PendenciasPanel items={pendencias.items} />
    </>
  );
}
