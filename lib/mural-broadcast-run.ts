// lib/mural-broadcast-run.ts
// Uma rodada de publicação do mural da família: publica as campanhas vencidas
// (função SQL publish_due_family_broadcasts), entrega a trilha de boas-vindas
// (publish_due_family_track) e envia o e-mail de aviso das
// entregas pendentes. Usada pela rota do cron e pelo botão "Publicar agora" do
// gestor. Idempotente: repetir não duplica post nem e-mail, e e-mail que falhou
// é tentado de novo 2 vezes (MAX_ATTEMPTS = 1ª tentativa + 2), decisão de Bruno.
import { createAdminClient } from "./supabase/admin.ts";
import { APP_ORIGIN } from "./clinic-identity.ts";
import { sendEmail } from "./email.ts";
import { adminBroadcastAuthorDeps, ensureBroadcastAuthor } from "./mural-author.ts";
import { notifyPendingDeliveries, type PendingDelivery } from "./mural-broadcast-notify.ts";

const MAX_ATTEMPTS = 3;
const BATCH_LIMIT = 200;

export type BroadcastRoundResult =
  | { ok: true; published: number; sent: number; failed: number; notified: boolean }
  | { ok: false; error: string };

export async function runBroadcastRound(): Promise<BroadcastRoundResult> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any; // tabelas novas ainda fora de lib/database.types.ts

  // Os publicadores pulam a clínica sem o perfil "Equipe FaçaAmigos". Normalmente ele nasce no clique do
  // gestor; aqui garantimos que posts ativados direto no banco também saiam.
  const { data: activeClinics } = await db.from("family_broadcasts").select("clinic_id").eq("status", "agendada").limit(BATCH_LIMIT);
  for (const clinicId of new Set(((activeClinics ?? []) as { clinic_id: string }[]).map((r) => r.clinic_id))) {
    await ensureBroadcastAuthor(adminBroadcastAuthorDeps(admin, clinicId)).catch((e) =>
      console.error("[Mural] Falha ao criar o autor do mural:", e),
    );
  }

  const { data: calendarPublished, error: publishError } = await db.rpc("publish_due_family_broadcasts");
  if (publishError) {
    console.error("[Mural] Falha ao publicar campanhas vencidas:", publishError);
    return { ok: false, error: "publish_failed" };
  }
  // Trilha de boas-vindas (migration 20261221020000). Falha aqui não derruba o
  // calendário geral nem o envio dos avisos: fica no log e a rodada segue.
  const { data: trackPublished, error: trackError } = await db.rpc("publish_due_family_track");
  if (trackError) console.error("[Mural] Falha ao publicar a trilha de boas-vindas:", trackError);
  const published = ((calendarPublished as number) ?? 0) + ((trackError ? 0 : (trackPublished as number)) ?? 0);

  if (!process.env.BREVO_API_KEY) {
    console.warn("[Mural] BREVO_API_KEY ausente: publicado, e-mails de aviso não enviados.");
    return { ok: true, published, sent: 0, failed: 0, notified: false };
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

  return { ok: true, published, ...result, notified: true };
}
