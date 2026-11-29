import { insertMessageRow } from "@/lib/messages-insert";
import { buildMessagePreview } from "@/lib/twilio";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

/**
 * Registra no histórico da conversa uma mensagem que o bot já enviou e atualiza a
 * prévia da lista. Quem envia por conta própria tem que chamar isto: sem o registro
 * a mensagem some do chat da recepção. A falha propaga; cada chamador decide se
 * ela derruba o fluxo ou só é logada.
 * `columns` traz o que varia por origem (patient_id, guardian_id, intent, ...).
 */
export async function recordBotMessage(
  client: Client,
  params: {
    conversationId: string;
    body: string;
    messageId?: string | null;
    deliveryStatus: "sent" | "failed";
    columns: Record<string, unknown>;
    touchLastMessageAt?: boolean;
    tolerantInsert?: boolean;
  },
): Promise<void> {
  const row = {
    ...params.columns,
    conversation_id: params.conversationId,
    sender_type: "bot",
    channel: "whatsapp",
    direction: "outbound",
    body: params.body,
    sent_at: new Date().toISOString(),
    twilio_sid: params.messageId ?? null,
    delivery_status: params.deliveryStatus,
  };
  if (params.tolerantInsert) await insertMessageRow(client, row);
  else await client.from("messages").insert(row);

  await client
    .from("twilio_conversations")
    .update({
      ...(params.touchLastMessageAt ? { last_message_at: new Date().toISOString() } : {}),
      last_message_preview: buildMessagePreview(params.body),
    })
    .eq("id", params.conversationId);
}
