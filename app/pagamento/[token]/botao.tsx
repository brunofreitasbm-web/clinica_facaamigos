"use client";

import { useActionState } from "react";
import type { EstadoForm } from "./actions";

/** Um único botão por estado; mostra o envio e não aceita duplo toque. */
export function BotaoAcao({ acao, token, texto, enviando, primario }: { acao: (t: string, p: EstadoForm) => Promise<EstadoForm>; token: string; texto: string; enviando: string; primario?: boolean }) {
  const [estado, enviar, pendente] = useActionState(acao.bind(null, token), { erro: null });
  return (
    <form action={enviar} className="flex flex-col items-center gap-3">
      <button type="submit" disabled={pendente} className={`btn min-h-[48px] w-full ${primario ? "btn-primary" : ""}`}>
        {pendente ? enviando : texto}
      </button>
      {estado.erro && (
        <p role="alert" className="m-0 text-sm" style={{ color: "var(--status-falta)" }}>
          {estado.erro}
        </p>
      )}
    </form>
  );
}
