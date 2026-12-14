"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, FileText } from "lucide-react";
import { gerarBoleto, generateMonthlyInvoice, markInvoicePaid, novaDataFatura, estornarFatura } from "./actions";

export function GenerateInvoiceButton({ contractId }: { contractId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleClick() {
    setError(null);
    startTransition(async () => {
      const res = await generateMonthlyInvoice(contractId);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" className="btn btn-ghost text-xs flex items-center gap-1" onClick={handleClick} disabled={isPending}>
        <Send size={12} /> {isPending ? "Gerando…" : "Gerar fatura e boleto"}
      </button>
      {error && <span className="text-[11px]" style={{ color: "var(--status-falta)" }}>{error}</span>}
    </div>
  );
}

export function MarkInvoicePaidButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleClick() {
    setError(null);
    startTransition(async () => {
      const res = await markInvoicePaid(invoiceId);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" className="btn btn-ghost text-xs flex items-center gap-1" onClick={handleClick} disabled={isPending}>
        <FileText size={12} /> {isPending ? "Salvando…" : "Marcar como Paga"}
      </button>
      {error && <span className="text-[11px]" style={{ color: "var(--status-falta)" }}>{error}</span>}
    </div>
  );
}

export type BoletoInfo = { id: string; boleto_url: string | null; invoice_url: string | null; pix_code: string | null; asaas_error: string | null };

/** Ação primária da fatura aberta: "Gerar boleto" -> "Abrir boleto" (+ copiar PIX). A baixa chega sozinha pelo Asaas. */
export function BoletoButton({ fatura }: { fatura: BoletoInfo }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(fatura.asaas_error);
  const [copiado, setCopiado] = useState(false);
  const link = fatura.boleto_url ?? fatura.invoice_url;

  if (link) {
    return (
      <div className="flex items-center gap-2">
        <a href={link} target="_blank" rel="noreferrer" className="btn btn-primary text-xs">
          Abrir boleto
        </a>
        {fatura.pix_code && (
          <button
            type="button"
            className="btn btn-ghost text-xs"
            onClick={async () => {
              await navigator.clipboard.writeText(fatura.pix_code!);
              setCopiado(true);
            }}
          >
            {copiado ? "PIX copiado" : "Copiar PIX"}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        className="btn btn-primary text-xs"
        disabled={isPending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const res = await gerarBoleto(fatura.id);
            if (!res.success) return setError(res.error);
            router.refresh();
          });
        }}
      >
        {isPending ? "Gerando…" : "Gerar boleto"}
      </button>
      {error && <span className="text-[11px]" style={{ color: "var(--status-falta)" }}>{error}</span>}
    </div>
  );
}

/** Ação secundária de fatura com boleto: escolher outro vencimento (até 90 dias). */
export function NovaDataButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!aberto) {
    return (
      <button type="button" className="btn btn-ghost text-xs" onClick={() => setAberto(true)}>
        Nova data
      </button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-1">
        <input type="date" aria-label="Novo vencimento" className="input text-xs" value={data} onChange={(e) => setData(e.target.value)} />
        <button
          type="button"
          className="btn btn-secondary text-xs"
          disabled={isPending || !data}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const res = await novaDataFatura(invoiceId, data);
              if (!res.success) return setError(res.error);
              setAberto(false);
              router.refresh();
            });
          }}
        >
          {isPending ? "Salvando…" : "Salvar"}
        </button>
      </div>
      {error && <span className="text-[11px]" style={{ color: "var(--status-falta)" }}>{error}</span>}
    </div>
  );
}

/** Estorno em duas etapas (pede confirmação): devolve o valor ao pagador pelo Asaas. */
export function EstornarButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!confirmando) {
    return (
      <button type="button" className="btn btn-ghost text-xs" onClick={() => setConfirmando(true)}>
        Estornar
      </button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-[11px] text-ink-soft">Devolver o valor ao pagador?</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn btn-primary text-xs"
          disabled={isPending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const res = await estornarFatura(invoiceId);
              if (!res.success) return setError(res.error);
              router.refresh();
            });
          }}
        >
          {isPending ? "Estornando…" : "Sim, estornar"}
        </button>
        <button type="button" className="btn btn-ghost text-xs" disabled={isPending} onClick={() => setConfirmando(false)}>
          Voltar
        </button>
      </div>
      {error && <span className="text-[11px]" style={{ color: "var(--status-falta)" }}>{error}</span>}
    </div>
  );
}
