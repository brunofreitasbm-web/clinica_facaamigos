"use server";

import { revalidatePath } from "next/cache";
import { emitirNota, type ResultadoEmissao } from "@/lib/nfse/emitir";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

export async function emitirNotaDaFatura(faturaId: string): Promise<ResultadoEmissao> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const resultado = await emitirNota(createAdminClient(), faturaId);
  revalidatePath("/supervisao/contratos");
  // A tela de configuração é só do gestor.
  if (!resultado.success && staff.role !== "gestor") return { ...resultado, configurar: false };
  return resultado;
}
