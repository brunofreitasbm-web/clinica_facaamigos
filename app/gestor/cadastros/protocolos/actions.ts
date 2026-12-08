"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/action-result";

export async function toggleProtocolActive(protocolId: string, nextActive: boolean): Promise<ActionResult> {
  if (!protocolId) return { success: false, error: "Protocolo não informado." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Sessão expirada — faça login de novo." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "gestor") {
    return { success: false, error: "Somente o gestor pode ativar ou desativar protocolos." };
  }

  const { error } = await supabase
    .from("protocols")
    .update({ active: nextActive })
    .eq("id", protocolId);

  if (error) {
    return { success: false, error: "Não foi possível atualizar o status do protocolo. Tente novamente." };
  }

  revalidatePath("/gestor/cadastros/protocolos");
  revalidatePath("/supervisao/playground");
  revalidatePath("/terapeuta", "layout");
  return { success: true };
}
