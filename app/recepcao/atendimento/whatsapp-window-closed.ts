import type { ConversationRow } from "@/lib/atendimento/types";
import { isWindowClosed } from "@/lib/whatsapp-window-pure";

/** true quando a janela de 24h do WhatsApp já fechou (ou nunca esteve
 * aberta — contato sem mensagem inbound registrada) e só um template
 * aprovado consegue reabrir a conversa. Regra única em lib/whatsapp-window-pure.ts. */
export function isWhatsappWindowClosed(conversation: Pick<ConversationRow, "lastInboundAt">): boolean {
  return isWindowClosed(conversation.lastInboundAt, Date.now());
}
