"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, CheckCircle2, ListOrdered, RotateCcw, User, UserCheck, UserMinus } from "lucide-react";
import type { ConversationRow } from "@/lib/atendimento/types";
import { nextMenuIndex } from "@/lib/menu-keyboard";
import { isWindowClosed } from "@/lib/whatsapp-window-pure";

export function MobileChatMenu({
  conversation,
  isMine,
  assigneeName,
  onClose,
  onAssignToggle,
  onBotToggle,
  onSendMenu,
  onViewContact,
  onCloseConversation,
  onReopenConversation,
}: {
  conversation: ConversationRow;
  isMine: boolean;
  assigneeName: string | null;
  onClose: () => void;
  onAssignToggle: (shouldAssign: boolean) => void;
  onBotToggle: (shouldEnableBot: boolean) => void;
  onSendMenu: () => void;
  onViewContact: () => void;
  onCloseConversation: () => void;
  onReopenConversation: () => void;
}) {
  const isClosed = conversation.status === "closed";
  // Janela de 24h do WhatsApp fechada: o menu (texto livre) não seria entregue.
  // O menu só monta ao abrir, então basta calcular uma vez.
  const [windowClosed] = useState(() => isWindowClosed(conversation.lastInboundAt, Date.now()));

  // Teclado: foco entra no primeiro item, setas navegam, Esc fecha (mesmo padrão de components/ui/menu.tsx).
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
  }, []);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      return onClose();
    }
    const list = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const next = nextMenuIndex(e.key, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (next === null) return;
    e.preventDefault();
    list[next]?.focus();
  }

  const assignLabel = isMine ? "Liberar conversa" : assigneeName ? `Assumir (hoje com ${assigneeName})` : "Assumir conversa";

  return (
    <div
      className="fixed inset-0 z-50"
      style={{ background: "color-mix(in srgb, var(--color-neutral-900) 18%, transparent)" }}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="menu"
        aria-label="Ações da conversa"
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
        className="absolute flex flex-col gap-0.5 rounded-[18px] bg-white p-1.5"
        style={{
          width: 272,
          top: "calc(env(safe-area-inset-top, 0px) + 64px)",
          right: 10,
          boxShadow: "0 12px 32px color-mix(in srgb, var(--color-text) 22%, transparent)",
        }}
      >
        {!isClosed && (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="btn menu-item"
            style={{ minHeight: 48 }}
            onClick={() => {
              onAssignToggle(!isMine);
              onClose();
            }}
          >
            {isMine ? <UserMinus size={18} color="var(--color-accent)" /> : <UserCheck size={18} color="var(--color-accent)" />}
            {assignLabel}
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="btn menu-item"
          style={{ minHeight: 48 }}
          onClick={() => onBotToggle(!conversation.isBotActive)}
        >
          {conversation.isBotActive ? <Bot size={18} color="var(--color-accent)" /> : <User size={18} color="var(--color-accent)" />}
          <span className="flex-1">{conversation.isBotActive ? "Bot ativo" : "Humano no controle"}</span>
          <span
            className="relative inline-flex shrink-0 items-center rounded-full transition-colors"
            style={{ width: 34, height: 20, background: conversation.isBotActive ? "var(--color-accent)" : "var(--color-neutral-300)" }}
          >
            <span
              className="inline-block h-4 w-4 rounded-full bg-white transition-transform"
              style={{ transform: conversation.isBotActive ? "translateX(16px)" : "translateX(2px)" }}
            />
          </span>
        </button>

        {!isClosed && (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="btn menu-item"
            style={{ minHeight: 48, opacity: windowClosed ? 0.5 : 1 }}
            disabled={windowClosed}
            onClick={() => {
              // O menu chega à família como se fosse o bot e devolve a conversa ao bot:
              // sempre confirma, não só quando havia humano no controle.
              if (!window.confirm("O menu será enviado à família como se fosse o bot e a conversa volta ao bot. Continuar?")) return;
              onSendMenu();
              onClose();
            }}
          >
            <ListOrdered size={18} color="var(--color-accent)" />
            <span className="flex flex-col">
              Enviar menu inicial
              {windowClosed && (
                <span className="text-[12px] font-medium" style={{ color: "var(--color-text-soft, var(--color-text))" }}>
                  Fora da janela de 24h: use um modelo
                </span>
              )}
            </span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="btn menu-item"
          style={{ minHeight: 48 }}
          onClick={onViewContact}
        >
          <User size={18} color="var(--color-accent)" />
          Ver contato
        </button>

        <div style={{ height: 1, margin: "4px 8px", background: "var(--color-paper-line)" }} />

        {isClosed ? (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="btn menu-item"
            style={{ minHeight: 48, color: "var(--color-accent)" }}
            onClick={onReopenConversation}
          >
            <RotateCcw size={18} color="var(--color-accent)" />
            Reabrir conversa
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="btn menu-item menu-item--danger"
            style={{ minHeight: 48 }}
            onClick={onCloseConversation}
          >
            <CheckCircle2 size={18} color="var(--color-error)" />
            Encerrar atendimento
          </button>
        )}
      </div>
    </div>
  );
}
