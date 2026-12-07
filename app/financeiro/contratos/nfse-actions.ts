"use server";

import { revalidatePath } from "next/cache";
import { emitirNota, type ResultadoEmissao } from "@/lib/nfse/emitir";
import { requireStaff } from "@/lib/require-staff";
import { createClient } from "@/lib/supabase/server";

export async function emitirNotaDaFatura(faturaId: string): Promise<ResultadoEmissao> {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const resultado = await emitirNota(await createClient(), faturaId);
  revalidatePath("/financeiro/contratos");
  return resultado;
}
