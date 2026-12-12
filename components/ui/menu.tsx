"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { isMenuOpenKey, nextMenuIndex, typeaheadIndex } from "@/lib/menu-keyboard";

/**
 * Menu/dropdown único do sistema (gatilho + painel + itens).
 * Teclado (padrão WAI-ARIA "menu button"): Enter/Espaço/seta abrem; setas,
 * Home/End e a primeira letra navegam; Esc fecha e devolve o foco ao gatilho;
 * Tab fecha. Foco entra no painel ao abrir; fora do painel, clique fecha.
 * Alvos >= 44px e foco visível vêm das classes `menu-*` em globals.css.
 */

export type MenuTone = "on-accent" | "on-dark" | "solid" | "default";

const MenuContext = createContext<{ close: () => void }>({ close: () => {} });

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])';

export function Menu({
  label,
  trigger,
  triggerLabel,
  tone = "default",
  align = "right",
  active = false,
  defaultOpen = false,
  children,
}: {
  /** Nome do painel (leitor de tela). */
  label: string;
  /** Conteúdo do gatilho (ícone/texto); o chevron é acrescentado. */
  trigger: ReactNode;
  /** `aria-label` do gatilho quando o texto visível não basta. */
  triggerLabel?: string;
  tone?: MenuTone;
  align?: "left" | "right";
  /** Marca o gatilho como seção atual (ex.: um item do grupo está ativo). */
  active?: boolean;
  /** Só para teste/SSR: renderiza o painel já aberto. */
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef<"first" | "last" | null>(null);
  const panelId = useId();

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const items = () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  // Ao abrir, o foco entra no painel: primeiro item (teclado) ou o próprio painel (mouse).
  useEffect(() => {
    if (!open) return;
    const list = items();
    const target = focusOnOpen.current;
    if (target === "first") list[0]?.focus();
    else if (target === "last") list[list.length - 1]?.focus();
    focusOnOpen.current = null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function onTriggerKeyDown(e: React.KeyboardEvent) {
    const openKey = isMenuOpenKey(e.key);
    if (openKey) {
      e.preventDefault();
      focusOnOpen.current = openKey.focus;
      setOpen(true);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      close(true);
    }
  }

  function onPanelKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    if (e.key === "Tab") return close(false);
    const list = items();
    const current = list.indexOf(document.activeElement as HTMLElement);
    const next =
      nextMenuIndex(e.key, current, list.length) ??
      (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey
        ? typeaheadIndex(list.map((el) => el.textContent ?? ""), e.key, current)
        : null);
    if (next === null) return;
    e.preventDefault();
    list[next]?.focus();
  }

  const toneClass = tone === "default" ? "" : ` menu-trigger--${tone}`;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={triggerLabel}
        onKeyDown={onTriggerKeyDown}
        onClick={(e) => {
          // detail === 0: clique vindo do teclado (Enter/Espaço) já leva o foco ao primeiro item.
          if (!open && e.detail === 0) focusOnOpen.current = "first";
          setOpen((v) => !v);
        }}
        className={`btn menu-trigger${toneClass}${active ? " is-active" : ""}`}
      >
        {trigger}
        <ChevronDown size={14} aria-hidden className="menu-chevron" />
      </button>

      {open && (
        <MenuContext.Provider value={{ close: () => close(false) }}>
          <div
            ref={panelRef}
            id={panelId}
            role="menu"
            aria-label={label}
            onKeyDown={onPanelKeyDown}
            className={`menu-panel menu-panel--${align} animate-fade-in`}
          >
            {children}
          </div>
        </MenuContext.Provider>
      )}
    </div>
  );
}

/** Item que navega (mesmos destinos de antes). */
export function MenuLink({
  href,
  current = false,
  children,
}: {
  href: string;
  current?: boolean;
  children: ReactNode;
}) {
  const { close } = useContext(MenuContext);
  return (
    <Link href={href} role="menuitem" tabIndex={-1} aria-current={current ? "page" : undefined} onClick={close} className="menu-item">
      {children}
    </Link>
  );
}

/** Item que executa uma ação. `type="submit"` serve para formulários (ex.: sair) e não fecha antes do envio. */
export function MenuButton({
  onSelect,
  type = "button",
  tone = "default",
  children,
}: {
  onSelect?: () => void;
  type?: "button" | "submit";
  tone?: "default" | "danger";
  children: ReactNode;
}) {
  const { close } = useContext(MenuContext);
  return (
    <button
      type={type}
      role="menuitem"
      tabIndex={-1}
      onClick={() => {
        onSelect?.();
        if (type !== "submit") close();
      }}
      className={tone === "danger" ? "btn menu-item menu-item--danger" : "btn menu-item"}
    >
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="menu-separator" />;
}

/** Cabeçalho informativo do painel (ex.: nome e e-mail). Não é item navegável. */
export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="menu-heading">{children}</div>;
}
