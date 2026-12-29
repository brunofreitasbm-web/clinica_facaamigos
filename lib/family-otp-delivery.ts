// Entrega do código de acesso no celular — pura (envios injetados), testável com `node --test`.
// Cada canal só depende do próprio provedor: desligar a Twilio não desliga o WhatsApp da Meta.

export type OtpPhoneDeps = {
  /** O provedor de WhatsApp ativo (Twilio ou Meta) está configurado. */
  whatsappReady: boolean;
  /** Twilio configurada com número de SMS. */
  smsReady: boolean;
  /** Identificador do modelo de autenticação (`{{1}}` = código). */
  templateId: string | undefined;
  sendWhatsApp: (contentSid: string) => Promise<{ success: boolean }>;
  sendSms: () => Promise<{ success: boolean }>;
};

/** "sem_canal" = não há como enviar; "falhou" = havia canal e todos recusaram. */
export type OtpPhoneResult = "whatsapp" | "sms" | "sem_canal" | "falhou";

export async function deliverOtpToPhone(deps: OtpPhoneDeps): Promise<OtpPhoneResult> {
  const whatsapp = deps.whatsappReady && Boolean(deps.templateId);
  if (!whatsapp && !deps.smsReady) return "sem_canal";

  // WhatsApp primeiro: custa uma fração do SMS no Brasil. SMS é a reserva.
  if (whatsapp) {
    const res = await deps.sendWhatsApp(deps.templateId as string).catch(() => null);
    if (res?.success) return "whatsapp";
  }
  if (deps.smsReady) {
    const res = await deps.sendSms().catch(() => null);
    if (res?.success) return "sms";
  }
  return "falhou";
}
