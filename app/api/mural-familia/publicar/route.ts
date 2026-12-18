import { NextResponse } from "next/server";
import { cronRoute } from "@/lib/cron-route";
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_ORIGIN } from "@/lib/clinic-identity";
import { sendEmail } from "@/lib/email";
import { notifyPendingDeliveries, type PendingDelivery } from "@/lib/mural-broadcast-notify";

/**
 * Publicações programadas do mural da família (docs/superpowers/specs/
 * 2026-12-18-programacao-mural-familia-design.md). Chamada pelo pg_cron em dia
 * útil às 10h (migration 20261218150000): publica as campanhas vencidas pela
 * função SQL publish_due_family_broadcasts() e envia o e-mail de aviso de cada
 * entrega pendente. Idempotente: repetir a chamada não duplica post nem e-mail,
 * e e-mail que falhou é tentado de novo até MAX_ATTEMPTS vezes.
 */
const MAX_ATTEMPTS = 5;
const BATCH_LIMIT = 200;

export const POST = cronRoute(async () => {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any; // tabelas novas ainda fora de lib/database.types.ts

  const { data: published, error: publishError } = await db.rpc("publish_due_family_broadcasts");
  if (publishError) {
    console.error("[Mural] Falha ao publicar campanhas vencidas:", publishError);
    return NextResponse.json({ error: "publish_failed" }, { status: 500 });
  }

  if (!process.env.BREVO_API_KEY) {
    console.warn("[Mural] BREVO_API_KEY ausente: publicado, e-mails de aviso não enviados.");
    return NextResponse.json({ published, sent: 0, failed: 0, notified: false });
  }

  const attempts = new Map<string, number>();
  const key = (broadcastId: string, profileId: string) => `${broadcastId}:${profileId}`;

  const fetchPending = async (limit: number): Promise<PendingDelivery[]> => {
    const { data: rows, error } = await db
      .from("family_broadcast_deliveries")
      .select("broadcast_id, profile_id, notify_attempts")
      .is("notified_at", null)
      .lt("notify_attempts", MAX_ATTEMPTS)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error || !rows?.length) return [];

    const profileIds = [...new Set((rows as { profile_id: string }[]).map((r) => r.profile_id))];
    const { data: guardians } = await db
      .from("guardians")
      .select("profile_id, full_name, email")
      .in("profile_id", profileIds)
      .not("email", "is", null);

    const byProfile = new Map<string, { name: string | null; email: string }>();
    for (const g of (guardians ?? []) as { profile_id: string; full_name: string | null; email: string }[]) {
      if (g.email?.trim() && !byProfile.has(g.profile_id)) byProfile.set(g.profile_id, { name: g.full_name, email: g.email });
    }

    // Sem e-mail cadastrado: aposenta a entrega para ela não ocupar o início da fila.
    const noEmail = (rows as { broadcast_id: string; profile_id: string }[]).filter((r) => !byProfile.has(r.profile_id));
    if (noEmail.length) {
      await Promise.all(
        noEmail.map((r) =>
          db
            .from("family_broadcast_deliveries")
            .update({ notify_attempts: MAX_ATTEMPTS, notify_error: "sem e-mail cadastrado" })
            .eq("broadcast_id", r.broadcast_id)
            .eq("profile_id", r.profile_id),
        ),
      );
    }

    const pending: PendingDelivery[] = [];
    for (const r of rows as { broadcast_id: string; profile_id: string; notify_attempts: number }[]) {
      const g = byProfile.get(r.profile_id);
      if (!g) continue;
      attempts.set(key(r.broadcast_id, r.profile_id), r.notify_attempts);
      pending.push({ broadcastId: r.broadcast_id, profileId: r.profile_id, guardianName: g.name, email: g.email });
    }
    return pending;
  };

  const result = await notifyPendingDeliveries({
    fetchPending,
    send: (message) => sendEmail(message),
    mark: async (delivery, r) => {
      const update = r.ok
        ? { notified_at: new Date().toISOString(), notify_error: null }
        : {
            notify_attempts: (attempts.get(key(delivery.broadcastId, delivery.profileId)) ?? 0) + 1,
            notify_error: r.error.slice(0, 500),
          };
      await db
        .from("family_broadcast_deliveries")
        .update(update)
        .eq("broadcast_id", delivery.broadcastId)
        .eq("profile_id", delivery.profileId);
    },
    portalUrl: `${APP_ORIGIN}/familia`,
    limit: BATCH_LIMIT,
  });

  return NextResponse.json({ published, ...result, notified: true });
});
