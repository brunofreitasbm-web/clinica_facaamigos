import { cronRoute } from "@/lib/cron-route";
import { NextResponse } from "next/server";

/**
 * Lembrete de anamnese pré-consulta (pg_cron, a cada 30min — ver
 * supabase/migrations/20260906000017_anamnesis_prefill_requests.sql).
 *
 * DESATIVADO: a pré-anamnese por WhatsApp foi descontinuada e o convite/lembrete
 * trazia os botões "Sim, vamos começar" / "Preencher na clínica". A rota continua
 * respondendo (o cron não quebra), mas não envia nada.
 */
export const POST = cronRoute(async () => {
  return NextResponse.json({ sent: 0, failed: 0, disabled: true });
});
