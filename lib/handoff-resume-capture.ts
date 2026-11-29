import { createAdminClient } from "@/lib/supabase/admin";
import { formatE164Phone } from "@/lib/twilio";
import { buildResumeSnapshot, type ResumeSnapshot, type SessionRow } from "@/lib/handoff-resume-pure";

/**
 * Foto da sessão do telefone (ou `null` se não há etapa que valha retomar), tirada no
 * escalonamento ANTES de a sessão ser zerada. Nunca lança. Fica fora de
 * lib/handoff-resume.ts para a oferta de avaliação poder usá-la sem importar o
 * módulo que, por sua vez, chama a oferta.
 */
export async function captureResumeSnapshot(phone: string): Promise<ResumeSnapshot | null> {
  try {
    const e164 = formatE164Phone(phone.replace("whatsapp:", ""));
    const { data } = await createAdminClient()
      .from("chatbot_sessions")
      .select("current_step, flow, lead_id, collected_data")
      .eq("phone_number", e164)
      .maybeSingle();
    return buildResumeSnapshot(data as SessionRow | null, new Date().toISOString());
  } catch (err) {
    console.error("[Handoff Resume] falha ao capturar a sessão:", err);
    return null;
  }
}
