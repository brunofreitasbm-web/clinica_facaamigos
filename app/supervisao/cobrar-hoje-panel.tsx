"use client";

import { useState, useTransition } from "react";
import { reenviarLink } from "./cobranca-actions";
import type { ItemCobranca } from "@/lib/asaas/fila-cobranca";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function situacao(i: ItemCobranca): { texto: string; cor: string } {
  if (i.grupo === "atrasada") {
    const d = Math.abs(i.dias);
    return { texto: i.escalada ? `Atrasada há ${d} dias · escalada` : `Atrasada há ${d} ${d === 1 ? "dia" : "dias"}`, cor: "var(--status-falta)" };
  }
  if (i.grupo === "hoje") return { texto: "Vence hoje", cor: "var(--color-ink)" };
  return { texto: `Vence em ${i.dias} ${i.dias === 1 ? "dia" : "dias"}`, cor: "var(--color-ink-soft)" };
}

function Linha({ item }: { item: ItemCobranca }) {
  const [pending, start] = useTransition();
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(item.erro);
  const s = situacao(item);

  function clicar() {
    if (pending || enviado) return;
    setErro(null);
    setEnviado(true); // otimista: volta atrás se o servidor recusar
    start(async () => {
      const r = await reenviarLink(item.id);
      if (!r.success) {
        setEnviado(false);
        setErro(r.error);
      }
    });
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">{item.paciente}</p>
        <p className="text-xs" style={{ color: s.cor }}>
          {s.texto} · {brl(item.valor)}
          {item.ultimoAviso && !enviado ? " · aviso já enviado" : ""}
        </p>
        {erro && (
          <p role="alert" className="text-xs" style={{ color: "var(--status-falta)" }}>
            {erro}
          </p>
        )}
      </div>
      <button type="button" className="btn btn-primary min-h-11 text-xs" onClick={clicar} disabled={pending || enviado} aria-live="polite">
        {enviado ? (pending ? "Enviando…" : "Link enviado") : item.temBoleto ? "Reenviar link" : "Gerar e enviar link"}
      </button>
    </li>
  );
}

/** Fila do que cobrar agora, da mais urgente para a menos. Some quando não há nada a cobrar. */
export function CobrarHojePanel({ itens }: { itens: ItemCobranca[] }) {
  if (itens.length === 0) return null;
  return (
    <section aria-labelledby="cobrar-hoje" className="mb-8">
      <h2 id="cobrar-hoje" className="mb-1 text-base font-semibold text-ink">
        Cobrar hoje · {itens.length}
      </h2>
      <ul className="divide-y" style={{ borderColor: "var(--color-divider)" }}>
        {itens.map((i) => (
          <Linha key={i.id} item={i} />
        ))}
      </ul>
    </section>
  );
}
