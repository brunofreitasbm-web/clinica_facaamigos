import {
  WHATSAPP_WINDOW_CLOSED_ERROR_CODES as TWILIO_WINDOW_CLOSED_ERROR_CODES,
  getTwilioContentSidForCategory,
  isTwilioConfigured,
  sendTwilioWhatsApp,
  type SendMessageOptions,
  type SendMessageResult,
} from "@/lib/twilio";
import { isMetaConfigured, sendMetaWhatsApp } from "@/lib/whatsapp/meta";
import { META_WINDOW_CLOSED_ERROR_CODES } from "@/lib/whatsapp/meta-pure";
import { resolveWhatsAppProviderId, type WhatsAppProviderId } from "@/lib/whatsapp/provider-pure";

/**
 * Porta única de envio de WhatsApp. Os chamadores (bots, recepção, crons)
 * falam com este módulo e não sabem qual provedor está por trás — a troca
 * Twilio → Cloud API da Meta acontece aqui, controlada por `WHATSAPP_PROVIDER`
 * (padrão "twilio"). SMS e Voz continuam em `lib/twilio.ts`.
 * Passos da virada: docs/migracao-whatsapp-cloud-api.md.
 */

export type { SendMessageOptions, SendMessageResult, WhatsAppProviderId };

/**
 * `contentSid` é o identificador do modelo nos dois provedores. No "meta" ele é
 * traduzido para nome + componentes pelo catálogo (meta-content-catalog.json).
 */
interface WhatsAppProvider {
  id: WhatsAppProviderId;
  isConfigured(): boolean;
  send(options: SendMessageOptions): Promise<SendMessageResult>;
  /** Códigos de erro que significam "fora da janela de 24h; só template reabre". */
  windowClosedErrorCodes: readonly number[];
  /** Identificador de template configurado para a categoria do fluxo. */
  templateIdForCategory(category: string): string | undefined;
}

const twilioProvider: WhatsAppProvider = {
  id: "twilio",
  isConfigured: isTwilioConfigured,
  send: sendTwilioWhatsApp,
  windowClosedErrorCodes: TWILIO_WINDOW_CLOSED_ERROR_CODES,
  templateIdForCategory: getTwilioContentSidForCategory,
};

const metaProvider: WhatsAppProvider = {
  id: "meta",
  isConfigured: isMetaConfigured,
  send: sendMetaWhatsApp,
  windowClosedErrorCodes: META_WINDOW_CLOSED_ERROR_CODES,
  templateIdForCategory: getTwilioContentSidForCategory,
};

const NOT_AVAILABLE_ERROR = "Provedor de WhatsApp indisponível: confira WHATSAPP_PROVIDER (twilio | meta).";

const invalidProvider: WhatsAppProvider = {
  id: "twilio",
  isConfigured: () => false,
  send: async () => ({ success: false, channel: "whatsapp", error: NOT_AVAILABLE_ERROR }),
  windowClosedErrorCodes: [],
  templateIdForCategory: () => undefined,
};

function getWhatsAppProvider(): WhatsAppProvider {
  const id = resolveWhatsAppProviderId(process.env.WHATSAPP_PROVIDER);
  if (id === "twilio") return twilioProvider;
  if (id === "meta") return metaProvider;
  return invalidProvider;
}

export function sendWhatsApp(options: SendMessageOptions): Promise<SendMessageResult> {
  return getWhatsAppProvider().send(options);
}

/** O provedor ativo (não necessariamente a Twilio) tem credenciais para enviar. */
export function isWhatsAppConfigured(): boolean {
  return getWhatsAppProvider().isConfigured();
}

export function getWhatsAppTemplateForCategory(category: string): string | undefined {
  return getWhatsAppProvider().templateIdForCategory(category);
}

export function isWhatsAppWindowClosedError(errorCode: number | undefined): boolean {
  return errorCode !== undefined && getWhatsAppProvider().windowClosedErrorCodes.includes(errorCode);
}
