"use server";

import { revalidatePath } from "next/cache";
import { emitirNota, type ResultadoEmissao } from "@/lib/nfse/emitir";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

export async function emitirNotaDaFatura(faturaId: string): Promise<ResultadoEmissao> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
<<<<<<<< HEAD:app/supervisao/contratos/nfse-actions.ts
  const resultado = await emitirNota(createAdminClient(), faturaId);
  revalidatePath("/supervisao/contratos");
========
  const resultado = await emitirNota(await createClient(), faturaId);
  revalidatePath("/financeiro/contratos");
>>>>>>>> origin/modulo-financeiro:app/financeiro/contratos/nfse-actions.ts
  return resultado;
}
