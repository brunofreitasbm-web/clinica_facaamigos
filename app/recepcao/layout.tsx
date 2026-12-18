import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID, CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { getReceptionQueue, isAuthorizationQueueItem } from "@/lib/reception-queue";
import { dropLeadsWithClosedChat } from "@/lib/closed-chat-filter";
import { RecepcaoNav } from "@/components/recepcao-nav";
import { BonusFloatingWidget } from "@/components/bonus-floating-widget";
import { DoorListAutoPrint } from "@/components/door-list-auto-print";
import { ParticularSaleAlert } from "@/components/particular-sale-alert";

export const dynamic = "force-dynamic";

/**
 * Layout do módulo Recepção — monta o cabeçalho (RecepcaoNav) em toda tela
 * do módulo. Cada página sob app/recepcao só entrega o conteúdo daquela tela.
 */
export default function RecepcaoLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Os selos custam a fila inteira: a barra aparece na hora e eles preenchem depois. */}
      <Suspense fallback={<RecepcaoNav />}>
        <RecepcaoNavComSelos />
      </Suspense>
      {children}
      {modal}
      <BonusFloatingWidget />
      <DoorListAutoPrint />
      <ParticularSaleAlert />
    </div>
  );
}

async function RecepcaoNavComSelos() {
  const supabase = await createClient();
  const today = todayInTimeZone(CLINIC_TIMEZONE);

  const [queue, { count: chegadasCount }, { count: waitlistCount }] = await Promise.all([
    getReceptionQueue(supabase, DEV_CLINIC_ID),
    // Chegadas declaradas pelo QR ainda não confirmadas (nem descartadas/
    // expiradas) — badge visível em toda a /recepcao, não só na página
    // dedicada, porque não dá para assumir que alguém está com ela aberta.
    supabase
      .from("checkin_requests")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("service_date", today)
      .eq("status", "aguardando"),
    // Lista de espera do WhatsApp (whatsapp_waitlist ainda fora de database.types.ts).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any)
      .from("whatsapp_waitlist")
      .select("id", { count: "exact", head: true })
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("status", "aguardando") as Promise<{ count: number | null }>,
  ]);

  const toAuthorizeCount = (await dropLeadsWithClosedChat(supabase, queue.filter(isAuthorizationQueueItem))).visible.length;

  return <RecepcaoNav chegadasCount={chegadasCount ?? 0} toAuthorizeCount={toAuthorizeCount} waitlistCount={waitlistCount ?? 0} />;
}
