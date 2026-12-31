"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { isValidCpf } from "@/lib/family-registration-pure";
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

/** CPF de quem recebe a nota (responsável financeiro). Preenchido na própria tela de contratos. */
export async function salvarCpfResponsavel(guardianId: string, cpf: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const digitos = cpf.replace(/\D/g, "");
  if (!isValidCpf(digitos)) return { success: false, error: "CPF inválido. Confira os números." };

  const admin = createAdminClient();
  const { data: responsavel } = await admin
    .from("guardians")
    .select("id, patients!inner(clinic_id)")
    .eq("id", guardianId)
    .eq("patients.clinic_id", DEV_CLINIC_ID)
    .maybeSingle();
  if (!responsavel) return { success: false, error: "Responsável não encontrado. Atualize a página." };

  const { error } = await admin.from("guardians").update({ cpf: digitos }).eq("id", guardianId);
  if (error) return { success: false, error: "Não foi possível salvar o CPF. Tente de novo." };
  revalidatePath("/supervisao/contratos");
  return { success: true };
}
