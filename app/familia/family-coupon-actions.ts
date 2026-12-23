"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { saveFamilyRegistration } from "@/lib/family-registration";
import { fetchWifiCoupon } from "@/lib/wifi-coupon";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "Pegar meu cupom" do post do cupom de 60% no Mural (FAMILIA-XXXX). Um por responsável, uso único, 15 dias,
 * no Playground ou no Circuito; as regras vivem na função do PDV. Exige o termo de privacidade aceito.
 * Quem não tem e-mail informa um no próprio post; o e-mail só é gravado depois de o cupom sair.
 */
export async function claimFamilyCoupon(patientId: string, rawEmail?: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Faça login novamente." };

  const { data: guardian } = await supabase
    .from("guardians")
    .select("id, full_name, phone, email, lgpd_consent_at")
    .eq("patient_id", patientId)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (!guardian) return { success: false, error: "Seu cadastro de responsável não foi encontrado. Fale com a recepção." };
  if (!guardian.lgpd_consent_at) return { success: false, error: "Aceite o termo de privacidade antes de pegar o cupom." };

  const email = (rawEmail ?? guardian.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { success: false, error: "Digite um e-mail válido." };

  const coupon = await fetchWifiCoupon(guardian, { issue: true, kind: "familia60", email });
  if (coupon.state !== "issued" && coupon.state !== "redeemed" && coupon.state !== "expired") {
    return { success: false, error: "Não foi possível gerar o cupom agora. Tente de novo ou fale com a recepção." };
  }
  if (!guardian.email) {
    await saveFamilyRegistration(supabase, patientId, { email });
  }
  revalidatePath("/familia");
  return { success: true };
}
