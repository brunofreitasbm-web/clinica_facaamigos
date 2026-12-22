// lib/mural-author.ts
// Autor dos posts programados do mural: um perfil dedicado por clínica
// ("Equipe FaçaAmigos"), para a família ver a equipe e não o nome de quem
// cadastrou a campanha. feed_posts.author_id é obrigatório e referencia
// profiles, e profiles.id referencia auth.users: o perfil nasce de um usuário
// sem login (e-mail fictício, senha aleatória descartada) e inativo, para não
// aparecer em listas de equipe nem poder entrar no sistema.
import { randomUUID } from "node:crypto";
import type { createAdminClient } from "./supabase/admin.ts";

export const BROADCAST_AUTHOR_NAME = "Equipe FaçaAmigos";

export type BroadcastAuthorDeps = {
  findAuthorId: () => Promise<string | null>;
  createAuthUser: () => Promise<string>;
  createProfile: (userId: string) => Promise<void>;
  saveAuthorId: (userId: string) => Promise<void>;
};

/** Devolve o autor da clínica, criando-o na primeira vez. */
export async function ensureBroadcastAuthor(deps: BroadcastAuthorDeps): Promise<string> {
  const existing = await deps.findAuthorId();
  if (existing) return existing;
  const userId = await deps.createAuthUser();
  await deps.createProfile(userId);
  await deps.saveAuthorId(userId);
  return userId;
}

/** Liga ensureBroadcastAuthor ao Supabase Admin para uma clínica. */
export function adminBroadcastAuthorDeps(
  admin: ReturnType<typeof createAdminClient>,
  clinicId: string,
): BroadcastAuthorDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any; // coluna nova de clinics ainda fora de lib/database.types.ts
  return {
    findAuthorId: async () => {
      const { data } = await db.from("clinics").select("family_broadcast_author_id").eq("id", clinicId).maybeSingle();
      return (data?.family_broadcast_author_id as string | null) ?? null;
    },
    createAuthUser: async () => {
      const email = `mural-${clinicId}@equipe.invalid`;
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: randomUUID() + randomUUID(),
        email_confirm: true,
      });
      if (!error && data.user) return data.user.id;
      // Sobra de uma tentativa interrompida: o usuário já existe, então é reaproveitado.
      const { data: leftover } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
      if (leftover?.id) return leftover.id as string;
      throw new Error(error?.message ?? "Não foi possível criar o autor do mural.");
    },
    createProfile: async (userId) => {
      // upsert: o gatilho handle_new_auth_user já cria um perfil "terapeuta" ativo para todo usuário novo.
      const { error } = await db.from("profiles").upsert({
        id: userId,
        clinic_id: clinicId,
        role: "faturamento",
        full_name: BROADCAST_AUTHOR_NAME,
        active: false,
      });
      if (error) throw new Error(error.message);
    },
    saveAuthorId: async (userId) => {
      const { error } = await db.from("clinics").update({ family_broadcast_author_id: userId }).eq("id", clinicId);
      if (error) throw new Error(error.message);
    },
  };
}
