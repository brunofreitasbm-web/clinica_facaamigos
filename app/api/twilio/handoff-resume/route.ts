import { cronRoute } from "@/lib/cron-route";
import { NextResponse } from "next/server";
import { runHandoffResumeTick } from "@/lib/handoff-resume";

export const maxDuration = 60;

/**
 * Cron (pg_cron a cada 5 min, migration 20261107120000): oferece retomar o fluxo a quem pediu
 * atendente e não foi atendido, e alerta a equipe de conversa pendente além do SLA.
 * Mesmo padrão de autenticação de /api/twilio/inbound-retry.
 */
export const POST = cronRoute(async () => {
  try {
    return NextResponse.json(await runHandoffResumeTick());
  } catch (err) {
    console.error("[Twilio Handoff Resume] falhou:", err);
    return NextResponse.json({ error: "tick_failed" }, { status: 500 });
  }
});
