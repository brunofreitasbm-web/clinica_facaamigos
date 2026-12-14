"use client";

import { useMemo, useState, useTransition } from "react";
import { MessageSquareText, Send, Star } from "lucide-react";
import { replyToNpsDetractor } from "./actions";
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
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [markResolved, setMarkResolved] = useState(true);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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
            const effectiveStatus = statusOverrides[item.id] ?? item.alertStatus;
            const statusLabel =
              effectiveStatus && effectiveStatus !== "ok"
                ? ALERT_STATUS_LABEL[effectiveStatus] ?? null
                : null;
            const canReply =
              Boolean(item.surveyId) &&
              (effectiveStatus === "pending_contact" || effectiveStatus === "em_atendimento");
            const isReplying = replyOpenId === item.id;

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

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft">
                    <span className="font-semibold text-ink">{item.patientName}</span>
                    {item.guardianName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Responsável: {item.guardianName}</span>
                      </>
                    )}
                  </div>

                  {canReply && !isReplying && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                      onClick={() => {
                        setReplyOpenId(item.id);
                        setReplyText("");
                        setMarkResolved(true);
                        setReplyError(null);
                      }}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      Responder no Chat da Família
                    </button>
                  )}
                </div>

                {isReplying && item.surveyId && (
                  <div className="mt-1 flex flex-col gap-2 rounded-md border border-divider bg-paper p-3">
                    <textarea
                      className="input text-sm"
                      rows={3}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Escreva o retorno para a família (vai aparecer no Chat da Coordenação)…"
                      disabled={isPending}
                    />
                    <label className="flex items-center gap-2 text-xs text-ink-soft">
                      <input
                        type="checkbox"
                        checked={markResolved}
                        onChange={(e) => setMarkResolved(e.target.checked)}
                        disabled={isPending}
                      />
                      Marcar alerta como resolvido ao enviar
                    </label>
                    {replyError && (
                      <p role="alert" className="m-0 text-xs text-status-negative-text">
                        {replyError}
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isPending}
                        onClick={() => setReplyOpenId(null)}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isPending || replyText.trim().length < 5}
                        onClick={() => {
                          setReplyError(null);
                          startTransition(async () => {
                            const res = await replyToNpsDetractor(item.surveyId!, replyText, markResolved);
                            if (!res.ok) {
                              setReplyError(res.error);
                              return;
                            }
                            setStatusOverrides((prev) => ({ ...prev, [item.id]: res.nextStatus }));
                            setReplyOpenId(null);
                            setReplyText("");
                          });
                        }}
                      >
                        {isPending ? "Enviando…" : "Enviar retorno"}
                      </button>
                    </div>
                  </div>
                )}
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
