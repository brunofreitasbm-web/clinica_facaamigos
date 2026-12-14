"use client";

import { useMemo, useState } from "react";
import { MessageSquareText, Star } from "lucide-react";
import {
  countNpsMessagesByStar,
  filterNpsMessagesByStar,
  type NpsMessageItem,
  type NpsStarRating,
} from "./nps-messages-pure";

const STAR_OPTIONS: readonly NpsStarRating[] = [5, 4, 3, 2, 1];
const PAGE_SIZE = 10;

const ALERT_STATUS_LABEL: Record<string, string> = {
  pending_contact: "Aguardando contato",
  em_atendimento: "Em atendimento",
  resolvido: "Resolvido",
};

function starBadgeClasses(stars: NpsStarRating | null): string {
  if (stars == null) {
    return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  }
  if (stars >= 4) {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
  }
  if (stars === 3) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
  }
  return "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
}

export function NpsMessagesPanel({ items }: { items: NpsMessageItem[] }) {
  const [starFilter, setStarFilter] = useState<NpsStarRating | "all">("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const counts = useMemo(() => countNpsMessagesByStar(items), [items]);
  const filtered = useMemo(() => filterNpsMessagesByStar(items, starFilter), [items, starFilter]);
  const visibleItems = filtered.slice(0, visibleCount);
  const remaining = filtered.length - visibleItems.length;

  const handleSelectFilter = (next: NpsStarRating | "all") => {
    setStarFilter(next);
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <section className="flex flex-col gap-4" aria-label="Mensagens de satisfação recebidas">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0 text-base font-semibold">
            Mensagens recebidas (todas as estrelas)
          </h6>
          <p className="m-0 mt-0.5 text-xs text-ink-soft">
            Comentários enviados pelas famílias em qualquer nota — de 1 a 5 estrelas e NPS mensal.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filtrar mensagens por estrela"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => handleSelectFilter("all")}
            aria-pressed={starFilter === "all"}
            className={`min-h-[36px] rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              starFilter === "all"
                ? "border-rose-600 bg-rose-600 text-white"
                : "border-divider bg-surface text-ink-soft hover:bg-surface-subtle"
            }`}
          >
            Todas ({items.length})
          </button>

          {STAR_OPTIONS.map((star) => {
            const active = starFilter === star;
            return (
              <button
                key={star}
                type="button"
                onClick={() => handleSelectFilter(star)}
                aria-pressed={active}
                className={`flex min-h-[36px] items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-rose-600 bg-rose-600 text-white"
                    : "border-divider bg-surface text-ink-soft hover:bg-surface-subtle"
                }`}
              >
                <span>{star} ★</span>
                <span className={active ? "text-rose-100" : "text-ink-faint"}>({counts[star]})</span>
              </button>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-divider bg-surface-subtle/50 px-6 py-8 text-center">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-ink-soft dark:bg-slate-800">
            <MessageSquareText className="h-5 w-5" />
          </div>
          <p className="m-0 text-sm font-semibold text-ink">Nenhuma mensagem recebida ainda</p>
          <p className="m-0 mt-1 max-w-md text-xs text-ink-soft">
            Assim que uma família escrever um comentário em qualquer pesquisa (1 a 5 ★ ou NPS mensal), a mensagem aparece aqui.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-divider bg-surface-subtle/50 px-6 py-8 text-center gap-3">
          <p className="m-0 text-sm font-medium text-ink-soft">
            Nenhuma mensagem recebida com {starFilter} ★.
          </p>
          <button
            type="button"
            onClick={() => handleSelectFilter("all")}
            className="min-h-[36px] rounded-lg border border-divider bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
          >
            Ver todas as estrelas
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleItems.map((item) => {
            const isLow = item.stars != null && item.stars <= 2;
            const statusLabel =
              item.alertStatus && item.alertStatus !== "ok"
                ? ALERT_STATUS_LABEL[item.alertStatus] ?? null
                : null;

            return (
              <article
                key={item.id}
                className="flex flex-col gap-2 rounded-lg border px-4 py-3"
                style={{
                  borderColor: isLow ? "var(--status-falta, #d92d20)" : "var(--color-divider)",
                  background: isLow ? "rgba(217,45,32,0.04)" : "transparent",
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.stars != null && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${starBadgeClasses(item.stars)}`}
                      >
                        <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                        {item.stars} ★
                      </span>
                    )}

                    {item.scale === "0-10" && item.rawScore != null && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Nota {item.rawScore}/10
                      </span>
                    )}

                    <span className="rounded-full border border-divider px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                      {item.sourceLabel}
                    </span>

                    {statusLabel && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                        {statusLabel}
                      </span>
                    )}
                  </div>

                  <span className="text-xs text-ink-faint">{item.dateLabel}</span>
                </div>

                <p className="m-0 text-sm leading-relaxed text-ink">
                  &ldquo;{item.message}&rdquo;
                </p>

                <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
                  <span className="font-semibold text-ink">{item.patientName}</span>
                  {item.guardianName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Responsável: {item.guardianName}</span>
                    </>
                  )}
                </div>
              </article>
            );
          })}

          {remaining > 0 && (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="self-start min-h-[36px] rounded-lg border border-divider bg-surface px-4 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle transition-colors cursor-pointer"
            >
              Mostrar mais ({remaining} restante{remaining === 1 ? "" : "s"})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
