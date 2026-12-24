"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Search, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { HealthPlanBadge } from "@/components/health-plan-badge";
import type { ConversationFilter } from "@/lib/atendimento/filters";
import type { ConversationRow } from "@/lib/atendimento/types";
import { waitingSince } from "@/lib/atendimento/waiting";
import {
  isParticularPriority,
  isPriorityEscalation,
  PARTICULAR_PRIORITY_COLOR,
  priorityLabel,
} from "@/lib/atendimento/priority-pure";
import { LastSenderIndicator } from "@/components/atendimento/last-sender-indicator";
import { DEFAULT_WAIT_ALERT_MINUTES, type ConversationSection } from "@/lib/atendimento/sections-pure";

export type MobileTab = "conversas" | "leads" | "encerradas";

function initialsOf(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .filter((char) => char && /\p{L}/u.test(char))
    .map((char) => char.toUpperCase())
    .join("");
  return initials || "?";
}

function minutesSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
}

function relativeTime(iso: string | null): string {
  const minutes = minutesSince(iso);
  if (minutes === null) return "";
  if (minutes < 1) return "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return `${days} d`;
}

function useNowTick(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

const TABS: { key: MobileTab; label: string }[] = [
  { key: "conversas", label: "Conversas" },
  { key: "leads", label: "Leads" },
  { key: "encerradas", label: "Encerradas" },
];

const CHIPS: { key: ConversationFilter; label: string }[] = [
  { key: "abertas", label: "Abertas" },
  { key: "aguardando", label: "Aguardando" },
  { key: "nao_lidas", label: "Não lidas" },
  { key: "minhas", label: "Minhas" },
];

export function MobileQueue({
  conversations,
  sections = null,
  waitAlertMinutes = DEFAULT_WAIT_ALERT_MINUTES,
  tab,
  chip,
  search,
  searchOpen,
  waitingCount,
  chipCounts,
  tabCounts,
  currentUserId,
  staffNames,
  onTabChange,
  onChipChange,
  onSearchChange,
  onSearchOpenChange,
  onSelect,
}: {
  conversations: ConversationRow[];
  /** Seções da lista; `null` = lista plana (busca e Encerradas). */
  sections?: ConversationSection<ConversationRow>[] | null;
  /** Minutos de espera para o item ficar vermelho (segue `pending_sla_minutes`). */
  waitAlertMinutes?: number;
  tab: MobileTab;
  chip: ConversationFilter;
  search: string;
  searchOpen: boolean;
  waitingCount: number;
  chipCounts: Record<ConversationFilter, number>;
  tabCounts: { conversas: number; leads: number; encerradas: number };
  currentUserId: string | null;
  staffNames: Record<string, string>;
  onTabChange: (tab: MobileTab) => void;
  onChipChange: (chip: ConversationFilter) => void;
  onSearchChange: (value: string) => void;
  onSearchOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
}) {
  const now = useNowTick();

  return (
    <div className="flex h-full min-h-0 flex-col" style={{ background: "var(--color-surface)" }}>
      <header
        className="shrink-0"
        style={{
          background: "var(--color-accent)",
          color: "#fff",
          paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)",
          paddingInline: 16,
          paddingBottom: 0,
        }}
      >
        <div className="flex items-center gap-3" style={{ minHeight: 44 }}>
          <Link
            href="/recepcao"
            aria-label="Voltar para a Recepção"
            title="Voltar para a Recepção"
            className="flex h-11 w-11 -ml-2 shrink-0 items-center justify-center rounded-full"
          >
            <Logo variant="simbolo" tone="branco" height={26} />
          </Link>
          <h1
            className="min-w-0 flex-1 truncate"
            style={{
              fontFamily: "var(--font-display)",
              fontWeight: 600,
              fontSize: 22,
              letterSpacing: "-0.01em",
              color: "#fff",
              margin: 0,
            }}
          >
            Atendimento
          </h1>
          {!searchOpen && (
            <span
              className="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
              style={{ background: "color-mix(in srgb, #fff 14%, transparent)" }}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: "var(--color-error)" }} />
              {waitingCount} aguardando
            </span>
          )}
          <button /* ui-exempt: ícone no cabeçalho petróleo (busca) */
            type="button"
            aria-label={searchOpen ? "Fechar busca" : "Buscar conversa"}
            onClick={() => onSearchOpenChange(!searchOpen)}
            className="flex shrink-0 items-center justify-center rounded-full"
            style={{
              width: 40,
              height: 40,
              background: searchOpen ? "color-mix(in srgb, #fff 14%, transparent)" : "transparent",
              color: "#fff",
            }}
          >
            <Search size={18} />
          </button>
        </div>

        {searchOpen ? (
          <div className="flex items-center gap-2" style={{ marginTop: 6, paddingBottom: 10 }}>
            <label className="relative min-w-0 flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--color-neutral-400)" }}
              />
              <input /* ui-exempt: campo de busca branco arredondado sobre o cabeçalho petróleo */
                autoFocus
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onSearchOpenChange(false);
                }}
                placeholder="Buscar nome ou telefone"
                aria-label="Buscar conversa por nome ou telefone"
                className="w-full rounded-full border-0 text-[15px]"
                style={{ height: 44, padding: "10px 40px", background: "#fff", color: "var(--color-text)" }}
              />
              {search && (
                <button /* ui-exempt: ícone de limpar busca */
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => onSearchChange("")}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full"
                  style={{ background: "var(--color-neutral-200)" }}
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <button /* ui-exempt: texto branco sobre o cabeçalho petróleo */
              type="button"
              onClick={() => onSearchOpenChange(false)}
              className="shrink-0 text-[15px] font-bold"
              style={{ color: "#fff", minHeight: 44 }}
            >
              Cancelar
            </button>
          </div>
        ) : (
          <div className="flex gap-1" role="tablist" aria-label="Abas do Atendimento" style={{ marginTop: 6 }}>
            {TABS.map((t) => {
              const active = t.key === tab;
              const count = tabCounts[t.key];
              return (
                <button /* ui-exempt: aba do cabeçalho petróleo (seg-btn), não é botão de ação */
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTabChange(t.key)}
                  className="flex flex-1 items-center justify-center gap-1.5 text-[14px] font-bold"
                  style={{
                    padding: "10px 8px",
                    minHeight: 44,
                    borderTopLeftRadius: 14,
                    borderTopRightRadius: 14,
                    color: active ? "#fff" : "color-mix(in srgb, #fff 88%, transparent)",
                    background: active ? "color-mix(in srgb, #fff 14%, transparent)" : "transparent",
                    borderBottom: active ? "3px solid #fff" : "3px solid transparent",
                  }}
                >
                  {t.label}
                  <span
                    className="inline-flex items-center justify-center rounded-full text-[11px] font-bold tabular-nums"
                    style={{
                      minWidth: 20,
                      height: 20,
                      padding: "0 6px",
                      background: active ? "#fff" : "color-mix(in srgb, #fff 18%, transparent)",
                      color: active ? "var(--color-text)" : "#fff",
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Chips de sub-filtro — só na aba Conversas, escondidos com busca ativa */}
      {tab === "conversas" && !searchOpen && (
        <div
          className="flex shrink-0 gap-1.5 overflow-x-auto"
          style={{
            background: "#fff",
            padding: "10px 16px",
            borderBottom: "1px solid var(--color-paper-line-strong)",
          }}
        >
          {CHIPS.map((c) => {
            const active = c.key === chip;
            const count = chipCounts[c.key];
            const isWaitAlert = c.key === "aguardando" && count > 0;
            return (
              <button /* ui-exempt: chip de filtro (segmento), não é botão de ação */
                key={c.key}
                type="button"
                onClick={() => onChipChange(c.key)}
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full text-[12px] font-bold"
                style={{
                  padding: "6px 12px",
                  minHeight: 32,
                  border: `1.5px solid ${active ? "var(--color-accent)" : "var(--color-neutral-300)"}`,
                  background: active ? "var(--color-accent)" : "#fff",
                  color: active ? "#fff" : "var(--color-text)",
                }}
              >
                {c.label}
                <span
                  className="inline-flex items-center justify-center rounded-full text-[10px] font-bold tabular-nums"
                  style={{
                    minWidth: 18,
                    height: 16,
                    padding: "0 5px",
                    background: active
                      ? "color-mix(in srgb, #fff 22%, transparent)"
                      : isWaitAlert
                        ? "var(--color-error)"
                        : "var(--color-neutral-200)",
                    color: active ? "#fff" : isWaitAlert ? "#fff" : "var(--color-neutral-800)",
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto" style={{ background: "#fff" }}>
        {conversations.length === 0 ? (
          <p className="text-center text-[14px]" style={{ padding: "32px 16px", color: "var(--color-ink-faint)" }}>
            {search.trim() ? "Nenhuma conversa encontrada." : "Nenhuma conversa neste filtro."}
          </p>
        ) : (
          (sections ?? [{ key: "flat" as const, label: "", rows: conversations }]).map((section) => (
            <Fragment key={section.key}>
              {sections && (
                <div
                  className="flex items-end justify-between text-[11px] font-extrabold uppercase"
                  style={{
                    padding: "14px 16px 4px",
                    letterSpacing: "0.04em",
                    background: "var(--color-surface)",
                    borderBottom: "1px solid var(--color-paper-line)",
                    color: section.key === "precisa" ? "var(--color-error)" : "var(--color-neutral-500)",
                  }}
                >
                  <span>{section.label}</span>
                  <span style={{ color: "var(--color-neutral-500)" }}>{section.rows.length}</span>
                </div>
              )}
              {section.rows.map((c) => {
                const waitStart = waitingSince(c);
                const waitMinutes = now !== null && waitStart ? minutesSince(waitStart) : null;
                const isPriority = isPriorityEscalation(c);
                const waitAlert = isPriority || (waitMinutes !== null && waitMinutes >= waitAlertMinutes);
                const isParticular = isPriority && isParticularPriority(c.escalationReason);
                const assigneeName = c.assignedTo
                  ? c.assignedTo === currentUserId
                    ? "você"
                    : (staffNames[c.assignedTo]?.split(" ")[0] ?? "equipe")
                  : null;
                const isUnread = c.unreadCount > 0;

                return (
                  <button /* ui-exempt: item de lista (conversa) */
                    key={c.id}
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className="flex w-full items-center gap-3 text-left"
                    style={{
                      minHeight: 64,
                      padding: "10px 16px",
                      borderBottom: "1px solid var(--color-paper-line)",
                      boxShadow: isParticular
                        ? `inset 3px 0 0 ${PARTICULAR_PRIORITY_COLOR}`
                        : waitAlert
                          ? "inset 3px 0 0 var(--color-error)"
                          : undefined,
                    }}
                  >
                    {/* "Lead" (ainda não é paciente) vira contorno do avatar: um sinal a menos por item. */}
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold"
                      style={{
                        background: "var(--color-accent-2-100)",
                        color: "var(--color-accent-2-700)",
                        boxShadow: c.kind === "lead" ? "0 0 0 2px #fff, 0 0 0 4px var(--color-accent)" : undefined,
                      }}
                    >
                      {initialsOf(c.displayName)}
                      {c.kind === "lead" && <span className="sr-only"> (lead)</span>}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-bold" style={{ color: "var(--color-text)" }}>
                          {c.displayName}
                        </span>
                        {!sections && c.isBotActive && (
                          <Bot
                            size={13}
                            className="shrink-0"
                            style={{ color: "var(--color-neutral-400)" }}
                            aria-label="Bot ativo nesta conversa"
                          />
                        )}
                        {c.planName && <HealthPlanBadge name={c.planName} color={c.planColor} size="sm" />}
                      </span>
                      <span
                        className="mt-0.5 flex items-center gap-1.5 truncate text-[13px]"
                        style={{ color: "var(--color-neutral-500)" }}
                      >
                        {isParticular ? (
                          <span
                            className="inline-flex shrink-0 items-center gap-1 rounded-full text-[10px] font-extrabold"
                            style={{ padding: "1px 6px", background: PARTICULAR_PRIORITY_COLOR, color: "#fff" }}
                          >
                            <span
                              aria-hidden
                              style={{ width: 6, height: 6, background: "#fff", transform: "rotate(45deg)" }}
                            />
                            {priorityLabel(c.escalationReason)}
                          </span>
                        ) : isPriority ? (
                          <span
                            className="shrink-0 rounded-full text-[10px] font-extrabold"
                            style={{ padding: "1px 6px", background: "var(--color-error)", color: "#fff" }}
                          >
                            {priorityLabel(c.escalationReason)}
                          </span>
                        ) : waitMinutes !== null && (
                          <span
                            className="shrink-0 rounded-full text-[10px] font-extrabold"
                            style={{
                              padding: "1px 6px",
                              background: waitAlert ? "var(--color-error)" : "var(--color-accent-100)",
                              color: waitAlert ? "#fff" : "var(--color-accent-700)",
                            }}
                          >
                            Aguardando · {waitMinutes < 1 ? "agora" : relativeTime(waitStart)}
                          </span>
                        )}
                        <LastSenderIndicator sender={c.lastMessageSender} />
                        <span
                          className="truncate"
                          style={c.lastMessageSender === "contact" ? { color: "var(--color-text)", fontWeight: 600 } : undefined}
                        >
                          {c.lastMessagePreview
                            ? c.lastMessagePreview
                            : (c.guardianName ?? c.phoneNumber)}
                        </span>
                      </span>
                    </span>

                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        className="text-[11px] font-semibold"
                        style={{
                          color: waitAlert
                            ? "var(--color-error)"
                            : isUnread
                              ? "var(--color-accent)"
                              : "var(--color-neutral-400)",
                        }}
                      >
                        {now !== null ? relativeTime(c.lastMessageAt) : ""}
                      </span>
                      {isUnread && (
                        <span
                          className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-extrabold text-white"
                          style={{ background: "var(--color-accent)" }}
                        >
                          {c.unreadCount}
                        </span>
                      )}
                      {assigneeName && (
                        <span className="text-[10px] font-bold" style={{ color: "var(--color-ink-faint)" }}>
                          com {assigneeName}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </Fragment>
          ))
        )}
      </div>
    </div>
  );
}
