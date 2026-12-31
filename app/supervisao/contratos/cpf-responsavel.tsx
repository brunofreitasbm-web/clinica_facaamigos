"use client";

import { useId, useState, useTransition } from "react";
import { formatCpfMask } from "@/lib/masks";
import { salvarCpfResponsavel } from "./nfse-actions";

export type ResponsavelNota = { id: string; nome: string; cpfMascarado: string | null };

/** CPF de quem recebe a nota fiscal: campo aberto quando falta, "Corrigir" quando já existe. */
export function CpfResponsavel({ responsavel }: { responsavel: ResponsavelNota }) {
  const [editando, setEditando] = useState(false);
  const [cpf, setCpf] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, startTransition] = useTransition();
  const campo = useId();

  if (responsavel.cpfMascarado && !editando) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
        <span>
          Nota para {responsavel.nome}, CPF {responsavel.cpfMascarado}
        </span>
        <button type="button" className="btn btn-ghost min-h-11 text-xs" onClick={() => setEditando(true)}>
          Corrigir
        </button>
      </div>
    );
  }

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    startTransition(async () => {
      const r = await salvarCpfResponsavel(responsavel.id, cpf);
      if (!r.success) return setErro(r.error);
      setCpf("");
      setEditando(false);
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-1 py-1">
      <label htmlFor={campo} className="text-xs font-semibold text-ink-soft">
        CPF de {responsavel.nome}, para a nota fiscal
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={campo}
          className="input min-h-11"
          style={{ width: "11rem" }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="000.000.000-00"
          required
          value={cpf}
          onChange={(e) => setCpf(formatCpfMask(e.target.value))}
          aria-invalid={!!erro}
          aria-describedby={erro ? `${campo}-erro` : undefined}
        />
        <button type="submit" className="btn btn-secondary min-h-11 text-xs" disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar CPF"}
        </button>
        {editando && (
          <button type="button" className="btn btn-ghost min-h-11 text-xs" disabled={salvando} onClick={() => { setEditando(false); setErro(null); }}>
            Cancelar
          </button>
        )}
      </div>
      {erro && (
        <span id={`${campo}-erro`} role="alert" className="text-xs" style={{ color: "var(--status-falta)" }}>
          {erro}
        </span>
      )}
    </form>
  );
}
