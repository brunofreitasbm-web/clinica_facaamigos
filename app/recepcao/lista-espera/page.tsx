import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { WaitlistList, type WaitlistItem } from "./waitlist-list";

export const dynamic = "force-dynamic";

/**
 * Famílias que pediram a lista de espera pelo WhatsApp (hoje: agenda do IASEP
 * fechada até 04/01/2027). O bot grava em whatsapp_waitlist; aqui a recepção
 * chama cada família, na ordem de chegada.
 */
export default async function ListaEsperaPage() {
  const supabase = await createClient();
  // whatsapp_waitlist ainda não está em database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("whatsapp_waitlist")
    .select("id, conversation_id, phone_e164, plan_label, details, created_at")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("status", "aguardando")
    .order("created_at", { ascending: true })
    .limit(300);

  const items: WaitlistItem[] = ((data ?? []) as Array<Record<string, string | null>>).map((r) => ({
    id: String(r.id),
    conversationId: r.conversation_id,
    phone: String(r.phone_e164 ?? ""),
    plan: String(r.plan_label ?? ""),
    details: String(r.details ?? ""),
    createdAt: String(r.created_at),
  }));

  return (
    <PageContainer>
      <PageHeader
        hideTitle
        title="Lista de espera"
        description="Famílias que pediram vaga pelo WhatsApp. Chame na ordem de chegada."
      />
      {error ? (
        <p role="alert" className="card p-4 text-sm text-ink-soft">
          A lista de espera ainda não está ativa. Enquanto isso, quem pedir vaga aparece em Conversas.
        </p>
      ) : (
        <WaitlistList initialItems={items} />
      )}
    </PageContainer>
  );
}
