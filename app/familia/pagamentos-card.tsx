"use client";

import { useState } from "react";

export type FaturaFamilia = {
  id: string;
  due_date: string;
  amount: number;
  status: string;
  description: string | null;
  invoice_url: string | null;
  boleto_url: string | null;
  pix_code: string | null;
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ddmmaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function Linha({ f, atrasada }: { f: FaturaFamilia; atrasada: boolean }) {
  const [copiado, setCopiado] = useState(false);
  const boleto = f.boleto_url ?? f.invoice_url;

  async function copiar() {
    if (!f.pix_code) return;
    try {
      await navigator.clipboard.writeText(f.pix_code);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      window.prompt("Copie o código PIX:", f.pix_code);
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{brl(f.amount)}</p>
        <p className="text-xs" style={{ color: atrasada ? "var(--status-falta)" : "var(--color-neutral-600)" }}>
          {atrasada ? "Venceu em " : "Vence em "}
          {ddmmaa(f.due_date)}
          {f.description ? ` · ${f.description}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-3">
        {boleto && f.pix_code && (
          <a href={boleto} target="_blank" rel="noreferrer" className="text-xs underline" style={{ color: "var(--color-neutral-600)" }}>
            Ver boleto
          </a>
        )}
        {f.pix_code ? (
          <button type="button" className="btn btn-primary min-h-11 text-sm" onClick={copiar} aria-live="polite">
            {copiado ? "Código copiado" : "Copiar PIX"}
          </button>
        ) : boleto ? (
          <a href={boleto} target="_blank" rel="noreferrer" className="btn btn-primary min-h-11 text-sm">
            Abrir boleto
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** Faturas em aberto do filho. A ação principal é uma só: copiar o PIX (ou abrir o boleto se não houver PIX). */
export function PagamentosCard({ faturas, hoje }: { faturas: FaturaFamilia[]; hoje: string }) {
  if (faturas.length === 0) return null;
  return (
    <section id="pagamentos" className="card">
      <h6 className="m-0 mb-1">💳 Pagamentos</h6>
      <ul className="m-0 list-none p-0">
        {faturas.map((f) => (
          <Linha key={f.id} f={f} atrasada={f.status === "atrasado" || f.due_date < hoje} />
        ))}
      </ul>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs" style={{ color: "var(--color-neutral-600)" }}>
          Como pagar
        </summary>
        <p className="mt-2 text-xs" style={{ color: "var(--color-neutral-600)" }}>
          Toque em &quot;Copiar PIX&quot;, abra o aplicativo do seu banco, escolha PIX Copia e Cola e cole o código. O pagamento é reconhecido
          em instantes e você não precisa nos enviar comprovante. Só pague por links do portal ou do endereço oficial do Instituto.
        </p>
      </details>
    </section>
  );
}
