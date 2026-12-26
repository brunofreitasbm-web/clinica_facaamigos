"use client";

import type { CSSProperties, ReactNode } from "react";
import { GOOGLE_REVIEW_URL } from "@/lib/google-review";
import { recordGoogleReviewClick } from "./google-review-actions";

/** Todo link do portal para a avaliação no Google passa por aqui: abrir o link tira o convite fixo do início. */
export function GoogleReviewLink({ className, style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <a
      href={GOOGLE_REVIEW_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      style={style}
      onClick={() => void recordGoogleReviewClick().catch(() => {})}
    >
      {children}
    </a>
  );
}
