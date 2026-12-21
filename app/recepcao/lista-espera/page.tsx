import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import Link from "next/link";
import { iasepDraftsOutsideWaitlist } from "@/lib/iasep-agenda-notice-pure";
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
  // As duas consultas são independentes: rodam em paralelo.
  const [{ data, error }, { data: drafts }] = await Promise.all([
    (supabase as any)
      .from("whatsapp_waitlist")
      .select("id, conversation_id, phone_e164, plan_label, details, created_at")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("status", "aguardando")
      .order("created_at", { ascending: true })
      .limit(300),
    // Monitoramento: famílias que citaram o IASEP e ficaram em Novos contatos (ex.: mandaram
    // documentos antes do aviso). Rascunho aberto = sem ficha, não arquivado, sem agenda liberada.
    supabase
      .from("registration_drafts")
      .select("source_phone, complaint_hint:extracted->patient->>complaint_hint, insurer_name:extracted->insurance->>insurer_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .is("patient_id", null)
      .is("rejected_at", null)
      .is("scheduling_enabled_at", null)
      .neq("status", "rejected")
      .or("extracted->patient->>complaint_hint.ilike.*iasep*,extracted->insurance->>insurer_name.ilike.*iasep*")
      .limit(300),
  ]);

  const items: WaitlistItem[] = ((data ?? []) as Array<Record<string, string | null>>).map((r) => ({
    id: String(r.id),
    conversationId: r.conversation_id,
    phone: String(r.phone_e164 ?? ""),
    plan: String(r.plan_label ?? ""),
    details: String(r.details ?? ""),
    createdAt: String(r.created_at),
  }));

  const waitingPhones = ((data ?? []) as Array<{ phone_e164?: string | null }>).map((r) => String(r.phone_e164 ?? ""));
  const outside = iasepDraftsOutsideWaitlist(
    ((drafts ?? []) as Array<{ source_phone: string | null; complaint_hint: string | null; insurer_name: string | null }>),
    waitingPhones,
  ).length;

  return (
    <PageContainer>
      <PageHeader
        hideTitle
        title="Lista de espera"
        description="Famílias que pediram vaga pelo WhatsApp. Chame na ordem de chegada."
      />
      {outside > 0 && (
        <p role="status" className="card p-3 text-sm text-ink">
          {outside === 1 ? "1 família do IASEP está" : `${outside} famílias do IASEP estão`} em Novos contatos, fora desta lista.{" "}
          <Link href="/recepcao/fila" className="font-semibold underline">
            Ver em Novos contatos
          </Link>
        </p>
      )}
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
