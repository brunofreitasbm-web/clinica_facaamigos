import { createClient } from "@/lib/supabase/server";
import { isEvaluationOfferPending } from "@/lib/evaluation-offer-pending";
import { SendOfferButton } from "./send-offer-button";

/** Só aparece quando a oferta de horários nunca saiu; em Suspense para não atrasar a ficha. */
export async function OfferPrompt({ patientId, fullName }: { patientId: string; fullName: string }) {
  const supabase = await createClient();
  const { pending } = await isEvaluationOfferPending(supabase, patientId);
  if (!pending) return null;
  return (
    <section className="rounded-md border border-paper-line-strong bg-paper px-4 py-3">
      <SendOfferButton patientId={patientId} firstName={fullName.split(" ")[0]} />
    </section>
  );
}
