import { ExternalLink, Star } from "lucide-react";
import { CLINIC_NAME } from "@/lib/clinic-identity";
import { GOOGLE_REVIEW_URL } from "@/lib/google-review";

/**
 * Convite direto no Mural da Família para avaliar a clínica no Google.
 * Exibido para todas as famílias (sem review gating).
 */
export function GoogleReviewCard() {
  return (
    <div
      className="card mt-3 flex flex-col gap-3"
      style={{
        borderLeft: "4px solid var(--color-accent-2)",
      }}
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{
            background: "var(--color-accent-2-100)",
            color: "var(--color-accent-2-600)",
          }}
        >
          <Star size={18} className="fill-current" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-bold text-ink">Avalie a {CLINIC_NAME} no Google</div>
          <p className="m-0 mt-0.5 text-xs leading-relaxed text-ink-soft">
            Sua experiência ajuda outras famílias a conhecerem nosso trabalho e a encontrarem apoio para seus filhos.
          </p>
        </div>
      </div>

      <a
        href={GOOGLE_REVIEW_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-gold btn-sm inline-flex items-center gap-1.5 self-start no-underline"
      >
        Avaliar no Google
        <ExternalLink size={14} aria-hidden />
      </a>
    </div>
  );
}
