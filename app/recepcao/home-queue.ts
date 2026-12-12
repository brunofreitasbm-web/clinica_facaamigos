import { DEV_CLINIC_ID } from "@/lib/constants";
import { getReceptionQueue, isAuthorizationQueueItem } from "@/lib/reception-queue";
import { dropLeadsWithClosedChat } from "@/lib/closed-chat-filter";
import type { SupabaseServer } from "./home-catalog";

// ── Demais pendências (§9.1): guia vencendo/poucas sessões já aparece
// acima com sua própria seção; aqui só as outras 4 categorias da fila
// unificada, resumidas — a lista completa fica em /recepcao/pacientes/pendencias.
export async function loadHomeQueue(supabase: SupabaseServer, day: string, today: string) {
  const [fullQueue, { count: chegadasPendingCount }] = await Promise.all([
    getReceptionQueue(supabase, DEV_CLINIC_ID),
    // Chegadas pelo QR da entrada ainda não confirmadas (só relevante pro dia
    // de hoje — não faz sentido mostrar isso navegando pra outra data).
    day === today
      ? supabase
          .from("checkin_requests")
          .select("id", { count: "exact", head: true })
          .eq("clinic_id", DEV_CLINIC_ID)
          .eq("service_date", today)
          .eq("status", "aguardando")
      : { count: 0 },
  ]);
  const otherPendingItems = fullQueue.filter(
    (item) => item.category !== "guia_vencendo" && item.category !== "guia_poucas_sessoes",
  );

  // Famílias novas na Fila de entrada: mesma conta do selo do menu (layout.tsx).
  const novasFamiliasCount = (await dropLeadsWithClosedChat(supabase, fullQueue.filter(isAuthorizationQueueItem))).visible.length;

  return { otherPendingItems, novasFamiliasCount, chegadasPendingCount };
}
