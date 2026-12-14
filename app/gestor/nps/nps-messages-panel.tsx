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
    return "bg-surface-subtle text-ink-soft";
  }
  if (stars >= 4) {
    return "bg-status-positive-soft text-status-positive-text";
  }
  if (stars === 3) {
    return "bg-status-warning-soft text-status-warning-text";
  }
  return "bg-status-negative-soft text-status-negative-text";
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
            className={`btn btn-sm rounded-full ${starFilter === "all" ? "btn-primary" : "btn-secondary"}`}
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
                className={`btn btn-sm rounded-full ${active ? "btn-primary" : "btn-secondary"}`}
              >
                <span>{star} ★</span>
                <span className={active ? "opacity-85" : "text-ink-faint"}>({counts[star]})</span>
              </button>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-divider bg-surface-subtle/50 px-6 py-8 text-center">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-surface-subtle text-ink-soft">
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
            className="btn btn-secondary btn-sm"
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
                  borderColor: isLow ? "var(--color-status-negative)" : "var(--color-divider)",
                  background: isLow ? "var(--color-status-negative-soft)" : "transparent",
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
                      <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink-soft">
                        Nota {item.rawScore}/10
                      </span>
                    )}

                    <span className="rounded-full border border-divider px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                      {item.sourceLabel}
                    </span>

                    {statusLabel && (
                      <span className="rounded-full bg-status-negative-soft px-2 py-0.5 text-[11px] font-semibold text-status-negative-text">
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
              className="btn btn-secondary btn-sm self-start"
            >
              Mostrar mais ({remaining} restante{remaining === 1 ? "" : "s"})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
