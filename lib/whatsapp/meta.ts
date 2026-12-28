import type { SendMessageOptions, SendMessageResult } from "@/lib/twilio";
import { formatE164Phone } from "@/lib/twilio";
import catalog from "@/lib/whatsapp/meta-content-catalog.json" with { type: "json" };
import { META_DEFAULT_API_VERSION, buildMetaMessage, type ContentCatalog } from "@/lib/whatsapp/meta-pure";

const TIMEOUT_MS = 15_000;

export function isMetaConfigured(): boolean {
  return Boolean(process.env.META_PHONE_NUMBER_ID && process.env.META_ACCESS_TOKEN);
}

export async function sendMetaWhatsApp(options: SendMessageOptions): Promise<SendMessageResult> {
  if (!isMetaConfigured()) {
    return { success: false, channel: "whatsapp", error: "WhatsApp da Meta não configurado (META_PHONE_NUMBER_ID e META_ACCESS_TOKEN)." };
  }
  const built = buildMetaMessage({ ...options, to: formatE164Phone(options.to) }, catalog as unknown as ContentCatalog);
  if ("error" in built) return { success: false, channel: "whatsapp", error: built.error };

  try {
    // Com mais de uma conta de mensagens no número, a Meta precisa saber qual paga e de qual é o modelo.
    const account = process.env.META_WABA_ID ? { messaging_account_id: process.env.META_WABA_ID } : {};
    const version = process.env.META_API_VERSION || META_DEFAULT_API_VERSION;
    const res = await fetch(`https://graph.facebook.com/${version}/${process.env.META_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...built.payload, ...account }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const out = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { code?: number; message?: string; error_data?: { details?: string } };
    };
    const messageId = out.messages?.[0]?.id;
    if (res.ok && messageId) return { success: true, channel: "whatsapp", messageId };
    const error = out.error?.error_data?.details || out.error?.message || `A Meta recusou o envio (HTTP ${res.status}).`;
    console.error("[Meta WhatsApp Error]:", out.error?.code, error);
    return { success: false, channel: "whatsapp", error, errorCode: out.error?.code };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error("[Meta WhatsApp Error]:", error);
    return { success: false, channel: "whatsapp", error };
  }
}

/** Troca a referência da mídia pelo arquivo: a Meta devolve um link de 5 minutos, que também exige o token. */
export async function fetchMetaMedia(ref: string): Promise<Response> {
  const headers = { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN ?? ""}` };
  const meta = await fetch(ref, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!meta.ok) return meta;
  const { url } = (await meta.json()) as { url: string };
  return fetch(url, { headers });
}
