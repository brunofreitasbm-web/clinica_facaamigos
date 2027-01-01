// Entrega do código de acesso no celular — pura (envios injetados), testável com `node --test`.
// Só WhatsApp (decisão de 01/01/2027: sem SMS de reserva). O e-mail é tratado antes, em otp-actions.

export type OtpPhoneDeps = {
  /** O provedor de WhatsApp ativo (Twilio ou Meta) está configurado. */
  whatsappReady: boolean;
  /** Identificador do modelo de autenticação (`{{1}}` = código). */
  templateId: string | undefined;
  sendWhatsApp: (contentSid: string) => Promise<{ success: boolean }>;
};

/** "sem_canal" = não há como enviar; "falhou" = o WhatsApp recusou. */
export type OtpPhoneResult = "whatsapp" | "sem_canal" | "falhou";

export async function deliverOtpToPhone(deps: OtpPhoneDeps): Promise<OtpPhoneResult> {
  if (!deps.whatsappReady || !deps.templateId) return "sem_canal";
  const res = await deps.sendWhatsApp(deps.templateId).catch(() => null);
  return res?.success ? "whatsapp" : "falhou";
}
