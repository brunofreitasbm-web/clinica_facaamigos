"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkIn, undoAutoFalta } from "@/app/recepcao/agenda/session-actions";
import type { CouponModel } from "@/lib/checkin-coupon";

type ActionResult =
  | { success: true; warning?: string; coupon?: CouponModel | null }
  | { success: false; error: string };

const SESSION_EXPIRED_ERROR: ActionResult = {
  success: false,
  error: "Sessão expirada. Faça login novamente.",
};

function revalidateChegadasViews() {
  revalidatePath("/recepcao/chegadas");
  revalidatePath("/recepcao");
}

/**
 * Confirma uma chegada declarada pelo QR: encadeia undoAutoFalta() (se a
 * rotina de 5min já tiver marcado falta enquanto a família esperava) e
 * checkIn() — a MESMA porta que o botão manual da agenda usa, para não
 * duplicar a checagem de guia (buildAuthorizationWarning). O `warning` de guia devolvido
 * por checkIn() precisa ser exibido pela UI — é o único ponto do fluxo do QR
 * em que a recepção olha a autorização antes do atendimento (ver F22 do plano).
 */
export async function confirmCheckinRequest(requestId: string, appointmentId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return SESSION_EXPIRED_ERROR;

  const { data: request } = await supabase
    .from("checkin_requests")
    .select("id, status")
    .eq("id", requestId)
    .maybeSingle();

  if (!request || request.status !== "aguardando") {
    return { success: false, error: "Essa chegada já foi resolvida." };
  }

  const { data: appointment } = await supabase
    .from("appointments")
    .select("status, auto_marked")
    .eq("id", appointmentId)
    .maybeSingle();

  if (!appointment) {
    return { success: false, error: "Sessão não encontrada." };
  }

  // A rotina de 5min pode ter marcado falta automática enquanto a família
  // esperava na sala (o guard em auto_resolve_appointments cobre a maioria
  // dos casos, mas não a janela entre a expiração da chegada e o clique).
  if (appointment.status === "falta_familia" && appointment.auto_marked) {
    const undone = await undoAutoFalta(appointmentId);
    if (!undone.success) return undone;
  }

  const result = await checkIn(appointmentId);
  if (!result.success) return result;

  const { error: updateError } = await supabase
    .from("checkin_requests")
    .update({
      status: "confirmado",
      appointment_id: appointmentId,
      resolved_at: new Date().toISOString(),
      resolved_by: user.id,
    })
    .eq("id", requestId)
    .eq("status", "aguardando"); // guarda contra confirmação dupla (dois cliques)

  if (updateError) {
    console.error("[confirmCheckinRequest] check-in feito mas não marcou a chegada como confirmada:", updateError);
  }

  revalidateChegadasViews();
  return result;
}

/** Descarta uma chegada — visitante que não era paciente, engano, teste. */
export async function discardCheckinRequest(requestId: string, note: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return SESSION_EXPIRED_ERROR;

  const { error } = await supabase
    .from("checkin_requests")
    .update({
      status: "descartado",
      resolved_at: new Date().toISOString(),
      resolved_by: user.id,
      resolution_note: note || null,
    })
    .eq("id", requestId)
    .eq("status", "aguardando");

  if (error) {
    return { success: false, error: "Não foi possível descartar a chegada." };
  }

  revalidateChegadasViews();
  return { success: true };
}
