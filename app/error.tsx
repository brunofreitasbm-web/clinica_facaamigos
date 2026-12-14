"use client";

import { useEffect } from "react";
import { reportUxError } from "@/components/friction-tracker";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Erro na página:", error);
    reportUxError("crash");
    if (error?.digest) {
      console.error("Digest do erro de servidor:", error.digest);
    }
  }, [error]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md w-full bg-paper rounded-xl shadow-lg border border-paper-line-strong p-6">
        <div className="w-12 h-12 rounded-full bg-status-negative-soft text-status-negative-text flex items-center justify-center mx-auto mb-4 font-bold text-xl">
          !
        </div>
        <h2 className="text-xl font-bold mb-2 text-ink">Não foi possível carregar esta tela</h2>
        <p className="text-sm text-ink-soft mb-6">
          Nada foi alterado. Tente de novo; se continuar, volte para o login.
        </p>
        <div className="flex gap-3 justify-center">
          <button
            type="button"
            onClick={() => reset()}
            className="btn btn-primary"
          >
            Tentar de novo
          </button>
          <a
            href="/login"
            className="btn btn-secondary"
          >
            Voltar para Login
          </a>
        </div>
      </div>
    </div>
  );
}
