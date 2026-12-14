"use client";

import { useEffect } from "react";
import { AlertCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

/** Erro de qualquer tela do módulo: mensagem simples e uma única saída. */
export default function MobileAtendimentoError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[m] falha ao carregar:", error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-4 py-10">
      <EmptyState
        icon={AlertCircle}
        title="Não foi possível carregar esta tela"
        description="Nada foi alterado. Tente de novo; se continuar, fale com a clínica."
        action={{ label: "Tentar de novo", onClick: reset }}
      />
    </div>
  );
}
