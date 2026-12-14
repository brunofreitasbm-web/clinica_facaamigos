"use client";

import { useState, useTransition } from "react";
import { markInvoicePaid } from "../contratos/actions";
import { descontoTexto, valorNaData } from "@/lib/particular-desconto-pure";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type FaturaAberta = { id: string; amount: number; descontoPct: number | null; descontoAte: string | null; vencimento: string };

/** Ação primária quando a fatura é paga na clínica: a data do recebimento decide o desconto de pontualidade. */
export function ConfirmarRecebimento({ fatura, hoje, rotulo }: { fatura: FaturaAberta; hoje: string; rotulo: string }) {
  const [data, setData] = useState(hoje);
  const [aberto, setAberto] = useState(false);
  const [feito, setFeito] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const valor = valorNaData(fatura.amount, fatura.descontoPct, fatura.descontoAte, data);

  if (feito) return <p className="text-xs text-ink-soft">Recebimento confirmado.</p>;
  if (!aberto) {
    return (
      <button type="button" className="btn btn-primary mt-2 min-h-11 text-xs" onClick={() => setAberto(true)}>
        Confirmar recebimento
      </button>
    );
  }
  return (
    <div className="mt-2 flex flex-col items-end gap-1 text-xs">
      <p className="text-ink-soft">
        {rotulo} · vence {fatura.vencimento.split("-").reverse().join("/")}
        {fatura.descontoPct && fatura.descontoAte ? ` · ${descontoTexto(fatura.descontoPct, fatura.descontoAte)}` : ""}
      </p>
      <label className="text-ink-soft">
        Recebido em
        <input type="date" className="input ml-2 text-xs" max={hoje} value={data} onChange={(e) => setData(e.target.value)} />
      </label>
      <p className="font-bold tabular-nums text-ink">{money(valor)}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary min-h-11 text-xs"
          disabled={isPending || !data}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const res = await markInvoicePaid(fatura.id, data);
              if (!res.success) return setError(res.error);
              setFeito(true);
            });
          }}
        >
          {isPending ? "Salvando…" : `Confirmar ${money(valor)}`}
        </button>
        <button type="button" className="btn btn-ghost text-xs" disabled={isPending} onClick={() => setAberto(false)}>
          Voltar
        </button>
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--status-falta)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
