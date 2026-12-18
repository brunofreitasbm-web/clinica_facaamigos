import { NextResponse } from "next/server";
import { cronRoute } from "@/lib/cron-route";
import { runBroadcastRound } from "@/lib/mural-broadcast-run";

/**
 * Publicações programadas do mural da família (docs/superpowers/specs/
 * 2026-12-18-programacao-mural-familia-design.md). Chamada pelo pg_cron em dia
 * útil às 10h (migration 20261218150000); a rodada em si vive em
 * lib/mural-broadcast-run.ts, que o botão "Publicar agora" do gestor também usa.
 */
export const POST = cronRoute(async () => {
  const result = await runBroadcastRound();
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 });
  return NextResponse.json(result);
});
