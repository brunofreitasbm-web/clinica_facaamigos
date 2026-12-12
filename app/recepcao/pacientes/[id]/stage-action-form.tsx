"use client";

import { useState, useTransition, type ReactNode } from "react";

export function StageActionForm({
  action,
  children,
  submitLabel,
  onSuccess,
  errorExtra,
}: {
  action: (formData: FormData) => Promise<{ success: true } | { success: false; error: string }>;
  children: ReactNode;
  submitLabel: string;
  onSuccess?: () => void;
  /** Campo que só faz sentido depois de um erro específico (só de componente cliente). */
  errorExtra?: (error: string) => ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-3"
      // onSubmit em vez de `action`: o React limpa o formulário depois de uma form action, mesmo com erro.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          const result = await action(formData);
          if (!result.success) {
            setError(result.error);
            return;
          }
          onSuccess?.();
        });
      }}
    >
      {children}
      {error && errorExtra?.(error)}
      <button type="submit" disabled={isPending} className="btn btn-primary min-h-11 self-start">
        {isPending ? "Salvando…" : submitLabel}
      </button>
      {error && (
        <p role="alert" className="text-sm text-status-negative-text">
          {error}
        </p>
      )}
    </form>
  );
}
