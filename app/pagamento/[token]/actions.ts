"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { aceitarPedido, cancelarAceite } from "@/lib/asaas/recorrente";

export type EstadoForm = { erro: string | null };

/** Aceitar: registra data, IP e aparelho e leva a família à tela segura do Asaas. */
export async function aceitar(token: string, ..._: [EstadoForm]): Promise<EstadoForm> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const r = await aceitarPedido(token, ip, h.get("user-agent"));
  if (!r.ok) return { erro: r.erro };
  redirect(r.url);
}

export async function cancelar(token: string, ..._: [EstadoForm]): Promise<EstadoForm> {
  const r = await cancelarAceite(token);
  if (!r.ok) return { erro: r.erro ?? "Não foi possível cancelar." };
  revalidatePath(`/pagamento/${token}`);
  return { erro: null };
}
