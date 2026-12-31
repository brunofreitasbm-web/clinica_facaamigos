"use client";

import { Receipt } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { emitirNotaDaFatura } from "./nfse-actions";

export function EmitirNotaButton({ faturaId, erroAnterior, teste }: { faturaId: string; erroAnterior?: string | null; teste: boolean }) {
  const [enviando, startTransition] = useTransition();
  const [erro, setErro] = useState<{ texto: string; pacienteId?: string; configurar?: boolean } | null>(erroAnterior ? { texto: erroAnterior } : null);

  function emitir() {
    setErro(null);
    startTransition(async () => {
      const r = await emitirNotaDaFatura(faturaId);
      if (!r.success) setErro({ texto: r.error, pacienteId: r.pacienteId, configurar: r.configurar });
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" className="btn btn-ghost flex min-h-[44px] items-center gap-1 text-sm" onClick={emitir} disabled={enviando}>
        <Receipt size={14} aria-hidden /> {enviando ? "Enviando…" : teste ? "Emitir nota de teste" : "Emitir nota"}
      </button>
      {erro && (
        <span role="alert" className="max-w-md text-xs" style={{ color: "var(--status-falta)" }}>
          {erro.texto}{" "}
          {erro.pacienteId && <Link href={`/recepcao/pacientes/${erro.pacienteId}`} className="font-semibold underline">Abrir ficha</Link>}
          {erro.configurar && <Link href="/gestor/configuracoes/nota-fiscal" className="font-semibold underline">Configurar</Link>}
        </span>
      )}
    </div>
  );
}
