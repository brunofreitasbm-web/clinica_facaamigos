"use client";

import { useOptimistic, useState, useTransition } from "react";
import { definirFormaPagamento } from "./actions";
import { comportamento, FORMAS_PAGAMENTO, formaDisponivel, type FormaPagamento } from "@/lib/particular-pagamento-pure";

/** Forma de pagamento do pacote. Troca otimista; volta e avisa se o servidor recusar. */
export function FormaPagamento({ contractId, atual, aceiteRecorrenteAtivo }: { contractId: string; atual: string; aceiteRecorrenteAtivo: boolean }) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [forma, setForma] = useOptimistic(atual, (_cur, nova: string) => nova);

  return (
    <label className="block text-xs text-ink-soft">
      Como paga
      <select
        className="input mt-1 min-h-11 w-full text-xs"
        value={forma}
        onChange={(e) => {
          const nova = e.target.value;
          setError(null);
          startTransition(async () => {
            setForma(nova);
            const res = await definirFormaPagamento(contractId, nova);
            if (!res.success) setError(res.error);
          });
        }}
      >
        {FORMAS_PAGAMENTO.map((f: FormaPagamento) => (
          <option key={f} value={f} disabled={!formaDisponivel(f, aceiteRecorrenteAtivo)}>
            {comportamento(f).rotulo}
            {formaDisponivel(f, aceiteRecorrenteAtivo) ? "" : " (aguardando o Asaas)"}
          </option>
        ))}
      </select>
      {error && (
        <span role="alert" className="mt-1 block" style={{ color: "var(--status-falta)" }}>
          {error}
        </span>
      )}
    </label>
  );
}
