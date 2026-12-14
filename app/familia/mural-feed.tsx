"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { FeedPostView, FeedReactionType } from "@/lib/feed-posts";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { useBackLayers } from "@/lib/use-back-handler";
import { markFeedPostRead, toggleFeedPostReaction } from "./actions";

type LightboxState = {
  postId: string;
  images: { id: string; url: string }[];
  index: number;
} | null;

export function MuralFeed({ posts, firstName }: { posts: FeedPostView[]; firstName: string }) {
  const [items, setItems] = useState<FeedPostView[]>(posts);
  const [lightbox, setLightbox] = useState<LightboxState>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setItems(posts);
  }, [posts]);

  useBackLayers([{ active: lightbox !== null, back: () => setLightbox(null) }]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
      if (e.key === "ArrowRight") {
        setLightbox((cur) => (cur ? { ...cur, index: (cur.index + 1) % cur.images.length } : null));
      }
      if (e.key === "ArrowLeft") {
        setLightbox((cur) =>
          cur ? { ...cur, index: (cur.index - 1 + cur.images.length) % cur.images.length } : null,
        );
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [lightbox]);

  function handleMarkRead(postId: string) {
    const target = items.find((p) => p.id === postId);
    if (!target || target.readByMe) return;
    setItems((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, readByMe: true, readCount: p.readCount + 1 } : p)),
    );
    startTransition(async () => {
      await markFeedPostRead(postId);
    });
  }

  function handleReact(postId: string, reaction: FeedReactionType) {
    setError(null);
    const snapshot = items;
    setItems((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const nextCounts = { ...p.reactionCounts };
        let nextMine: FeedReactionType | null = reaction;
        if (p.myReaction === reaction) {
          nextCounts[reaction] = Math.max(0, nextCounts[reaction] - 1);
          nextMine = null;
        } else {
          if (p.myReaction) nextCounts[p.myReaction] = Math.max(0, nextCounts[p.myReaction] - 1);
          nextCounts[reaction] += 1;
        }
        return {
          ...p,
          reactionCounts: nextCounts,
          myReaction: nextMine,
          readByMe: true,
          readCount: p.readByMe ? p.readCount : p.readCount + 1,
        };
      }),
    );

    startTransition(async () => {
      const res = await toggleFeedPostReaction(postId, reaction);
      if (!res.success) {
        setItems(snapshot);
        setError(res.error);
      }
    });
  }

  if (items.length === 0) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px 16px",
          textAlign: "center",
          background: "var(--color-surface)",
          borderRadius: "var(--radius-lg)",
          border: "1px dashed var(--color-divider)",
          gap: 6,
          marginTop: 6,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--color-text)" }}>Nenhum recado no mural</div>
        <p style={{ fontSize: 12, color: "var(--color-neutral-600)", margin: 0, maxWidth: 320, lineHeight: 1.4 }}>
          As novidades e momentos de {firstName} registrados pela equipe clínica aparecerão aqui.
        </p>
      </div>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--status-falta)" }}>
          {error}
        </p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 10 }}>
        {items.map((post) => {
          const images = post.media.filter((m) => m.mimeType.startsWith("image/"));
          const otherMedia = post.media.filter((m) => !m.mimeType.startsWith("image/"));
          return (
            <article key={post.id} className="card flex flex-col gap-2.5">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{post.authorName}</span>
                <span style={{ fontSize: 11, color: "var(--color-neutral-600)" }}>
                  {new Date(post.createdAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                </span>
              </div>

              {post.body && <p style={{ fontSize: 13, margin: 0, whiteSpace: "pre-wrap" }}>{post.body}</p>}

              {images.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {images.map((img, idx) => (
                    <button /* ui-exempt: miniatura clicável para ampliar foto */
                      key={img.id}
                      type="button"
                      aria-label={`Ampliar foto ${idx + 1} de ${post.authorName}`}
                      onClick={() => {
                        setLightbox({ postId: post.id, images, index: idx });
                        handleMarkRead(post.id);
                      }}
                      className="overflow-hidden rounded-md border border-divider p-0"
                      style={{ width: 96, height: 96, cursor: "zoom-in" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.url}
                        alt=""
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    </button>
                  ))}
                </div>
              )}

              {otherMedia.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {otherMedia.map((m) => (
                    <a
                      key={m.id}
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => handleMarkRead(post.id)}
                      className="btn btn-secondary btn-sm text-xs"
                    >
                      Abrir anexo
                    </a>
                  ))}
                </div>
              )}

              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
                style={{ borderColor: "var(--color-divider)" }}
              >
                <div className="flex items-center gap-2" role="group" aria-label="Reagir ao recado">
                  <button
                    type="button"
                    aria-pressed={post.myReaction === "heart"}
                    onClick={() => handleReact(post.id, "heart")}
                    className={`btn btn-sm rounded-full text-xs ${post.myReaction === "heart" ? "btn-primary" : "btn-secondary"}`}
                  >
                    ❤️ {post.reactionCounts.heart > 0 ? post.reactionCounts.heart : "Amei"}
                  </button>
                  <button
                    type="button"
                    aria-pressed={post.myReaction === "clap"}
                    onClick={() => handleReact(post.id, "clap")}
                    className={`btn btn-sm rounded-full text-xs ${post.myReaction === "clap" ? "btn-primary" : "btn-secondary"}`}
                  >
                    👏 {post.reactionCounts.clap > 0 ? post.reactionCounts.clap : "Parabéns"}
                  </button>
                </div>

                {post.readByMe ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft">
                    <Check size={14} aria-hidden /> Visto
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm text-xs"
                    onClick={() => handleMarkRead(post.id)}
                  >
                    Marcar como visto
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização da foto do mural"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/85 p-4"
        >
          <div className="flex w-full max-w-2xl items-center justify-between pb-3 text-white" onClick={(e) => e.stopPropagation()}>
            <span className="text-xs font-medium">
              {lightbox.index + 1} / {lightbox.images.length}
            </span>
            <button
              type="button"
              aria-label="Fechar foto"
              className="btn btn-secondary p-2"
              onClick={() => setLightbox(null)}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <div
            className="relative flex max-h-[80vh] w-full max-w-2xl items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {lightbox.images.length > 1 && (
              <button
                type="button"
                aria-label="Foto anterior"
                className="btn btn-secondary mr-2 p-2"
                onClick={() =>
                  setLightbox((cur) =>
                    cur ? { ...cur, index: (cur.index - 1 + cur.images.length) % cur.images.length } : null,
                  )
                }
              >
                <ChevronLeft size={18} aria-hidden />
              </button>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightbox.images[lightbox.index].url}
              alt=""
              className="max-h-[75vh] max-w-full rounded-lg object-contain"
            />
            {lightbox.images.length > 1 && (
              <button
                type="button"
                aria-label="Próxima foto"
                className="btn btn-secondary ml-2 p-2"
                onClick={() =>
                  setLightbox((cur) => (cur ? { ...cur, index: (cur.index + 1) % cur.images.length } : null))
                }
              >
                <ChevronRight size={18} aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
