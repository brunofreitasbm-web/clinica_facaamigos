import { createAdminClient } from "@/lib/supabase/admin";

// Ordem de progresso do status — usada para nunca deixar um callback atrasado
// (ex.: "delivered" chegando depois de "read", reentrega do provedor) regredir
// o status já registrado. failed/undelivered são terminais e nunca cedem
// lugar a um status "mais antigo".
const STATUS_RANK: Record<string, number> = {
  queued: 0,
  sending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
  undelivered: 5,
};

/** Grava o status de entrega de uma mensagem enviada. Serve à Twilio e à Meta (`twilio_sid` guarda o id dos dois). */
export async function applyDeliveryStatus(
  messageId: string,
  status: string,
  errorCode: string,
): Promise<"updated" | "status_regression"> {
  const dbStatus = status === "undelivered" ? "failed" : status;
  const supabase = createAdminClient();

  const { data: existing, error: fetchError } = await supabase
    .from("messages")
    .select("delivery_status")
    .eq("twilio_sid", messageId)
    .maybeSingle();
  if (fetchError) console.error("[WhatsApp Status DB Error]:", fetchError);

  const currentRank = existing?.delivery_status ? STATUS_RANK[existing.delivery_status] ?? -1 : -1;
  if ((STATUS_RANK[dbStatus] ?? -1) < currentRank) return "status_regression";

  const { error } = await supabase
    .from("messages")
    .update({ delivery_status: dbStatus, error_code: errorCode || null })
    .eq("twilio_sid", messageId);
  if (error) console.error("[WhatsApp Status DB Error]:", error);
  return "updated";
}
