"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { HeartHandshake } from "lucide-react";

import { countFamilyUnread } from "@/app/supervisao/familia-actions";
import { formatBadgeCount } from "@/lib/chat-fab-pure";
import { createClient } from "@/lib/supabase/client";

// Painel pesado: só baixa quando alguém abre.
const FamiliaPainel = dynamic(() => import("@/components/familia-painel").then((m) => m.FamiliaPainel), { ssr: false });

const POLL_MS = 60_000;

/**
 * Botão flutuante do Chat Famílias (Supervisão): fica logo acima do botão
 * do chat (bottom-5 + 4rem + folga) e abre o painel de mensagens com as famílias.
 */
export function FamiliaFab() {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    setUnread(await countFamilyUnread());
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), 300);
    };
    void refresh();
    const channel = supabase
      .channel("familia-fab-unread")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, schedule)
      .subscribe();
    const poll = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearTimeout(debounce);
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  return (
    <>
      <button /* ui-exempt: botão flutuante circular (FAB) */
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unread > 0 ? `Falar com as famílias: ${unread} mensagem(ns) sem resposta` : "Falar com as famílias"}
        title="Chat Famílias"
        className="fixed right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 print:hidden"
        style={{ bottom: "calc(1.25rem + 4rem + 0.75rem + env(safe-area-inset-bottom))", background: "var(--color-accent)" }}
      >
        <HeartHandshake className="h-7 w-7" aria-hidden />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-status-negative-text px-1.5 text-xs font-bold leading-none text-white ring-2 ring-white"
          >
            {formatBadgeCount(unread)}
          </span>
        )}
      </button>
      {open && <FamiliaPainel onClose={() => setOpen(false)} onChanged={() => void refresh()} />}
    </>
  );
}
