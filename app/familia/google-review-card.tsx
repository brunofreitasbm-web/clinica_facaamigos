import { GoogleReviewLink } from "./google-review-link";

/** Convite fixo no topo do portal, para todas as famílias, até a família abrir o link. */
export function GoogleReviewCard() {
  return (
    <section className="card flex flex-col gap-3" aria-labelledby="avaliar-google">
      <div>
        <h6 id="avaliar-google" style={{ color: "var(--color-accent-2-600)" }} className="m-0">Avalie a FaçaAmigos no Google</h6>
        <p className="text-sm text-ink m-0 mt-1">Sua opinião ajuda outras famílias a conhecer a clínica.</p>
      </div>
      <GoogleReviewLink className="btn btn-primary self-start">Avaliar no Google</GoogleReviewLink>
    </section>
  );
}
