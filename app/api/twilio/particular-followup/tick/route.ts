import { cronRoute } from "@/lib/cron-route";
import { NextResponse } from "next/server";
import { tickParticularFollowUps } from "@/lib/particular-followup";

export const maxDuration = 60;

/**
 * Follow-up do lead do atendimento particular (lib/particular-followup.ts):
 * 1º toque com 3h de silêncio, 2º com 21h, só dentro da janela de 24h do
 * WhatsApp e em horário comercial. Chamado a cada 30 min pelo pg_cron
 * (supabase/migrations/20261219200000_particular_followup_cron.sql).
 */
export const POST = cronRoute(async () => {
  try {
    return NextResponse.json(await tickParticularFollowUps());
  } catch (error) {
    console.error("[Particular Follow-up Tick Error]:", error);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
});
