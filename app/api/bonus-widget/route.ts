import { getMyBonusWidgetSummary } from "@/lib/bonus-widget-actions";

export const dynamic = "force-dynamic";

// Sessão e papel são conferidos em getMyBonusWidgetSummary (null = sem placar). Resposta é por usuário.
export async function GET() {
  return Response.json(await getMyBonusWidgetSummary(), { headers: { "Cache-Control": "private, no-store" } });
}
