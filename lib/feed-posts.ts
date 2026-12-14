import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";

export type FeedReactionType = "heart" | "clap";

export type FeedPostView = {
  id: string;
  body: string | null;
  createdAt: string;
  authorName: string;
  media: { id: string; url: string; mimeType: string }[];
  reactionCounts: Record<FeedReactionType, number>;
  myReaction: FeedReactionType | null;
  readByMe: boolean;
  readCount: number;
};

/**
 * Lê o mural (feed_posts + feed_media + reações/leituras) de um paciente e resolve signed URLs.
 * RLS de feed_posts/feed_media/feed_post_reactions/feed_post_reads é o portão real de acesso.
 */
export async function getFeedPosts(
  supabase: SupabaseClient<Database>,
  patientId: string,
  currentUserId?: string | null,
): Promise<FeedPostView[]> {
  const { data: rows } = await supabase
    .from("feed_posts")
    .select("id, body, created_at, profiles(full_name), feed_media(id, storage_path, mime_type)")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });

  if (!rows?.length) return [];

  const postIds = rows.map((r) => r.id);
  const db = supabase as unknown as SupabaseClient;

  const [{ data: reactionsRaw }, { data: readsRaw }] = await Promise.all([
    db
      .from("feed_post_reactions")
      .select("post_id, profile_id, reaction")
      .in("post_id", postIds)
      .then((r) => r, () => ({ data: null })),
    db
      .from("feed_post_reads")
      .select("post_id, profile_id")
      .in("post_id", postIds)
      .then((r) => r, () => ({ data: null })),
  ]);

  const reactionsByPost = new Map<string, { counts: Record<FeedReactionType, number>; mine: FeedReactionType | null }>();
  for (const r of (reactionsRaw as { post_id: string; profile_id: string; reaction: string }[] | null) ?? []) {
    if (r.reaction !== "heart" && r.reaction !== "clap") continue;
    const entry = reactionsByPost.get(r.post_id) ?? { counts: { heart: 0, clap: 0 }, mine: null };
    entry.counts[r.reaction] += 1;
    if (currentUserId && r.profile_id === currentUserId) entry.mine = r.reaction;
    reactionsByPost.set(r.post_id, entry);
  }

  const readsByPost = new Map<string, { count: number; byMe: boolean }>();
  for (const rd of (readsRaw as { post_id: string; profile_id: string }[] | null) ?? []) {
    const entry = readsByPost.get(rd.post_id) ?? { count: 0, byMe: false };
    entry.count += 1;
    if (currentUserId && rd.profile_id === currentUserId) entry.byMe = true;
    readsByPost.set(rd.post_id, entry);
  }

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

      const rx = reactionsByPost.get(row.id) ?? { counts: { heart: 0, clap: 0 }, mine: null };
      const rd = readsByPost.get(row.id) ?? { count: 0, byMe: false };

      return {
        id: row.id,
        body: row.body,
        createdAt: row.created_at,
        authorName,
        media,
        reactionCounts: rx.counts,
        myReaction: rx.mine,
        readByMe: rd.byMe,
        readCount: rd.count,
      };
    }),
  );
}
