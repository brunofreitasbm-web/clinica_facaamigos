"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { formatConversationPhone } from "@/app/recepcao/atendimento/format-phone";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { resolveWaitlistEntry } from "./actions";

export type WaitlistItem = {
  id: string;
  conversationId: string | null;
  phone: string;
  plan: string;
  details: string;
  createdAt: string;
};

const DATE_FMT = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: CLINIC_TIMEZONE });

function waitingLabel(createdAt: string): string {
  const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000);
  const since = DATE_FMT.format(new Date(createdAt));
  if (days <= 0) return `Entrou hoje (${since})`;
  return `Aguarda há ${days} dia${days === 1 ? "" : "s"} (desde ${since})`;
}

export function WaitlistList({ initialItems }: { initialItems: WaitlistItem[] }) {
  const [items, setItems] = useState(initialItems);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function resolve(item: WaitlistItem, status: "chamado" | "desistiu") {
    setError(null);
    setPendingId(item.id);
    // Otimista: some da lista na hora e volta para o lugar se o servidor recusar.
    const index = items.findIndex((i) => i.id === item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    startTransition(async () => {
      const res = await resolveWaitlistEntry(item.id, status);
      setPendingId(null);
      if (!res.success) {
        setItems((prev) => {
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, item);
          return next;
        });
        setError(res.error ?? "Não deu para salvar. Tente de novo.");
      }
    });
  }

  if (items.length === 0) {
    return <EmptyState title="Ninguém aguardando" description="Quando uma família pedir vaga pelo WhatsApp, ela aparece aqui." />;
  }

  return (
    <section aria-label="Famílias aguardando" className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">
        <span className="tabular-figure font-semibold text-ink">{items.length}</span>{" "}
        {items.length === 1 ? "família aguardando" : "famílias aguardando"}
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium" style={{ color: "var(--color-error)" }}>
          {error}
        </p>
      )}
      <ol className="flex flex-col gap-3">
        {items.map((item, position) => (
          <li key={item.id} className="card flex flex-wrap items-start justify-between gap-4 p-4">
            <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular-figure text-sm font-bold text-ink">{position + 1}º</span>
                <span className="text-sm font-semibold text-ink">{formatConversationPhone(item.phone)}</span>
                {item.plan && <span className="text-xs font-semibold text-ink-soft">{item.plan}</span>}
              </p>
              <p className="whitespace-pre-line text-sm text-ink" style={{ maxWidth: "70ch" }}>
                {item.details}
              </p>
              <p className="text-xs text-ink-soft">{waitingLabel(item.createdAt)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {item.conversationId && (
                <Link href={`/recepcao/atendimento?c=${item.conversationId}`} className="btn btn-ghost text-sm">
                  <MessageSquare size={16} aria-hidden="true" /> Abrir conversa
                </Link>
              )}
              <button
                type="button"
                className="btn btn-ghost text-sm"
                onClick={() => resolve(item, "desistiu")}
                disabled={pendingId === item.id}
              >
                Desistiu
              </button>
              <button
                type="button"
                className="btn btn-primary text-sm"
                onClick={() => resolve(item, "chamado")}
                disabled={pendingId === item.id}
              >
                Já chamei
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
