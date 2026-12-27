"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** Botão de formulário que mostra o envio e não aceita duplo clique. */
export function BotaoEnviar({ children, enviando, className = "btn btn-primary" }: { children: ReactNode; enviando: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? enviando : children}
    </button>
  );
}
