import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";

/** Mesmo prazo de vote_family_poll (20261218140000_family_broadcasts.sql). */
const POLL_OPEN_MS = 14 * 24 * 60 * 60 * 1000;

type FeedRow = {
  id: string;
  body: string | null;
  created_at: string;
  broadcast_id: string | null;
  poll_options: string[] | null;
  profiles: { full_name: string } | { full_name: string }[] | null;
  feed_media: { id: string; storage_path: string; mime_type: string }[] | null;
};

export type FeedPostView = {
  id: string;
  body: string | null;
  createdAt: string;
  authorName: string;
  /** Publicação programada: id da campanha e, se for enquete, as opções. Recado comum: nulos. */
  broadcastId: string | null;
  pollOptions: string[] | null;
  /** Enquete já encerrada (14 dias depois da publicação, igual a vote_family_poll no banco). */
  pollClosed: boolean;
  media: { id: string; url: string; mimeType: string }[];
};

/**
 * Lê o mural (feed_posts + feed_media) de um paciente e já resolve signed
 * URLs de mídia — usado tanto pela ficha da recepção (staff, que também
 * posta) quanto pelo portal da família (só leitura). RLS de feed_posts/
 * feed_media (20260904000022_family_feed.sql) é o portão real de quem pode
 * ver o quê; aqui só formatamos o que a query já devolveu.
 */
export async function getFeedPosts(
  supabase: SupabaseClient<Database>,
  patientId: string,
): Promise<FeedPostView[]> {
  // broadcast_id e poll_options (enquete do mural) ainda não estão em lib/database.types.ts.
  const { data } = await supabase
    .from("feed_posts")
    .select("id, body, created_at, broadcast_id, poll_options, profiles(full_name), feed_media(id, storage_path, mime_type)")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  const rows = data as unknown as FeedRow[] | null;

  if (!rows?.length) return [];

  let admin: ReturnType<typeof createAdminClient> | null = null;
  try {
    admin = createAdminClient();
  } catch {
    admin = null;
  }

  return Promise.all(
    rows.map(async (row) => {
      const authorName =
        (Array.isArray(row.profiles) ? row.profiles[0]?.full_name : row.profiles?.full_name) ?? "Equipe";
      const mediaRows = row.feed_media ?? [];
      const media = admin
        ? (
            await Promise.all(
              mediaRows.map(async (m) => {
                const { data: signed } = await admin!.storage
                  .from("family-feed-media")
                  .createSignedUrl(m.storage_path, SIGNED_URL_TTL_SECONDS);
                return signed ? { id: m.id, url: signed.signedUrl, mimeType: m.mime_type } : null;
              }),
            )
          ).filter((m): m is { id: string; url: string; mimeType: string } => m !== null)
        : [];
      return {
        id: row.id,
        body: row.body,
        createdAt: row.created_at,
        authorName,
        broadcastId: row.broadcast_id,
        pollOptions: row.poll_options,
        pollClosed: row.poll_options ? Date.now() > new Date(row.created_at).getTime() + POLL_OPEN_MS : false,
        media,
      };
    }),
  );
}
