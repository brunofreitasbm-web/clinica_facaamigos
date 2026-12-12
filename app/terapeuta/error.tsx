"use client";

import { useEffect } from "react";
import { AlertCircle } from "lucide-react";
import { PageContainer } from "@/components/page-container";
import { EmptyState } from "@/components/ui/empty-state";

/** Erro de qualquer tela do Terapeuta: o menu do módulo continua na tela e há uma saída. */
export default function TerapeutaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[terapeuta] falha ao carregar:", error);
  }, [error]);

  return (
    <PageContainer className="py-10">
      <EmptyState
        icon={AlertCircle}
        title="Não foi possível carregar esta tela"
        description="Nada foi alterado. Tente de novo; se continuar, avise o suporte."
        action={{ label: "Tentar de novo", onClick: reset }}
      />
    </PageContainer>
  );
}
