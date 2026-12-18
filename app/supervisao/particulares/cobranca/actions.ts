"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { asaas, AsaasError, cifrarChave, carregarConfig } from "@/lib/asaas/client";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

const falha = (error: string): ActionResult => ({ success: false, error });
const WEBHOOK_URL = "https://sistema.institutofacaamigos.com.br/api/webhooks/asaas";

/** Salva a chave e as taxas, testa a conexão e registra o webhook de pagamentos no Asaas. */
export async function conectarAsaas(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return falha(staff.error);

  const texto = (n: string) => String(formData.get(n) ?? "").trim();
  const ambiente = texto("ambiente");
  const multa = Number(texto("multa").replace(",", "."));
  const juros = Number(texto("juros").replace(",", "."));
  if (ambiente !== "SANDBOX" && ambiente !== "PRODUCAO") return falha("Escolha o ambiente.");
  if (!(multa >= 0 && multa <= 2)) return falha("A multa vai de 0% a 2%.");
  if (!(juros >= 0 && juros <= 1)) return falha("Os juros vão de 0% a 1% ao mês.");

  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const atual = await carregarConfig();
  const apiKey = texto("apiKey") || atual?.apiKey;
  if (!apiKey) return falha("Cole a chave de API do Asaas (Integrações > Chave de API).");

  const nova = { apiKey, ambiente, webhookToken: atual?.webhookToken ?? randomBytes(24).toString("hex"), multaPct: multa, jurosMesPct: juros } as const;
  try {
    const conta = await asaas.conta(nova);
    await asaas.registrarWebhook(nova, { url: WEBHOOK_URL, email: conta.email ?? "contato@institutofacaamigos.com.br" });
    const { error } = await admin.from("asaas_config").upsert({
      clinic_id: DEV_CLINIC_ID,
      api_key_cifrada: cifrarChave(apiKey),
      ambiente,
      webhook_token: nova.webhookToken,
      multa_pct: multa,
      juros_mes_pct: juros,
      conta_nome: conta.name ?? null,
      updated_by: staff.userId,
      updated_at: new Date().toISOString(),
    });
    if (error) return falha("Não foi possível salvar. Tente de novo.");
    revalidatePath("/supervisao/particulares/cobranca");
    return { success: true };
  } catch (e) {
    return falha(e instanceof AsaasError ? e.message : "Não foi possível conectar. Tente de novo.");
  }
}

/** Liga ou desliga a oferta de pagamento automático por link (o supervisor só vê o botão com ela ligada). */
export async function definirAceiteRecorrente(ativo: boolean): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return falha(staff.error);
  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data, error } = await admin.from("asaas_config").update({ aceite_recorrente_ativo: ativo, updated_by: staff.userId, updated_at: new Date().toISOString() }).eq("clinic_id", DEV_CLINIC_ID).select("clinic_id");
  if (error || !data?.length) return falha("Conecte o Asaas antes de ligar o pagamento automático.");
  revalidatePath("/supervisao/particulares");
  revalidatePath("/supervisao/particulares/cobranca");
  return { success: true };
}
