import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Usuário logado + perfil, uma vez por renderização: barra global, menu e layouts
 * perguntavam a mesma coisa ao Auth e ao banco várias vezes na mesma página.
 */
export const getSessionProfile = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, avatar_storage_path, can_create_pts, is_at_professional")
    .eq("id", user.id)
    .maybeSingle();

  return { user, profile };
});
