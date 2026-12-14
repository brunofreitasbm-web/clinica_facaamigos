"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { revalidatePath } from "next/cache";
import { lockOn } from "@/lib/locks-server";
import type { ActionResult } from "@/lib/action-result";
import { carregarSaldos } from "@/lib/particular-saldo";
import { avisoCheckout } from "@/lib/particular-saldo-pure";
import { addCalendarDays, monthBounds, monthStartOf } from "@/lib/period";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";

function mapAuthorizationGuardError(message: string): string {
  if (message.includes("exige authorization_id")) {
    return "Sessão sem autorização vinculada — não é possível fechar.";
  }
  if (message.includes("não está ativa")) {
    return "Autorização não está mais ativa.";
  }
  if (message.includes("fora da vigência")) {
    return "Sessão fora da vigência da autorização.";
  }
  if (message.includes("sem sessões restantes")) {
    return "Autorização sem sessões restantes.";
  }
  // Treino ABA fecha consumindo 3 sessões rateadas entre as guias ABA
  // (aba_training_consume_pool) — a falta aqui é de saldo somado, não de uma
  // guia específica.
  if (message.includes("saldo ABA insuficiente")) {
    return "Saldo das guias ABA não cobre o bloco de 2h (3 sessões).";
  }
  return "Não foi possível fechar a sessão. Tente de novo.";
}

/**
 * Terapeuta confirma que o atendimento começou de fato — distingue "Na
 * Recepção" (checkin_at, feito pela recepção) de "Em Atendimento"
 * (attendance_started_at, PRD §3). RLS de appointments_update já restringe
 * a `therapist_id = auth.uid()` (ou recepcao/supervisor/gestor).
 */
export async function startAttendance(appointmentId: string): Promise<ActionResult> {
  const gate = await requireStaff(["terapeuta"]);
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();

  const { data: appointment } = await supabase
    .from("appointments")
    .select("id, checkin_at, attendance_started_at, checkout_at")
    .eq("id", appointmentId)
    .maybeSingle();

  if (!appointment) {
    return { success: false, error: "Sessão não encontrada." };
  }
  if (!appointment.checkin_at && (await lockOn(supabase, "checkin_recepcao"))) {
    return { success: false, error: "Aguarde o check-in na recepção." };
  }
  if (appointment.checkout_at) {
    return { success: false, error: "Sessão já foi encerrada." };
  }
  if (appointment.attendance_started_at) {
    return { success: false, error: "Atendimento já iniciado." };
  }

  const { error } = await supabase
    .from("appointments")
    .update({ attendance_started_at: new Date().toISOString() })
    .eq("id", appointmentId);

  if (error) {
    return { success: false, error: "Não foi possível iniciar o atendimento. Tente de novo." };
  }

  revalidatePath("/terapeuta");
  revalidatePath("/terapeuta/agenda");
  return { success: true };
}

/**
 * Check-out feito pelo próprio terapeuta ao fim do atendimento (tela "Hoje",
 * card "Agora") — mesma regra de negócio do check-out da recepção
 * (app/recepcao/agenda/session-actions.ts), mas com client de sessão em vez
 * de admin: a RLS de appointments_update já restringe a therapist_id =
 * auth.uid() (ou recepcao/supervisor/gestor), então não precisamos (nem
 * devemos) contornar com admin client aqui.
 */
export async function checkOut(appointmentId: string): Promise<ActionResult | { success: true; aviso?: string }> {
  const gate = await requireStaff(["terapeuta"]);
  if (!gate.ok) return { success: false, error: gate.error };

  const supabase = await createClient();

  const { data: appointment } = await supabase
    .from("appointments")
    .select("id, patient_id, checkin_at, checkout_at, is_evaluation")
    .eq("id", appointmentId)
    .maybeSingle();

  if (!appointment) {
    return { success: false, error: "Sessão não encontrada." };
  }
  if (!appointment.checkin_at && (await lockOn(supabase, "checkin_recepcao"))) {
    return { success: false, error: "Aguarde o check-in na recepção." };
  }
  if (appointment.checkout_at) {
    return { success: false, error: "Check-out já registrado." };
  }
  // Regra de permissão e autoria (checkout_by) na função do banco: qualquer
  // terapeuta da clínica encerra, sem admin client. is_provisional não é tocado.
  const { error } = await supabase.rpc("therapist_checkout", { p_appointment_id: appointmentId });

  if (error) {
    return { success: false, error: mapAuthorizationGuardError(error.message ?? "") };
  }

  if (appointment.is_evaluation && appointment.patient_id) {
    // Check-out da 1ª avaliação = terapeuta fechou: marca o paciente como
    // avaliado (tira da fila de Autorizações / agenda de 1ª avaliação). A RLS
    // de patients não libera terapeuta, então usa admin — o patient_id vem de
    // um agendamento já validado como deste terapeuta.
    const { error: evaluatedError } = await createAdminClient()
      .from("patients")
      .update({ evaluated_at: new Date().toISOString() })
      .eq("id", appointment.patient_id)
      .is("evaluated_at", null);
    if (evaluatedError) console.error("[Session Checkout evaluated_at Warning]:", evaluatedError);

    try {
      const { dispatchAnamneseNps } = await import("@/lib/nps-dispatch");
      await dispatchAnamneseNps(appointment.patient_id, appointmentId);
    } catch (npsErr) {
      console.error("[Session Checkout NPS Dispatch Warning]:", npsErr);
    }
  }

  revalidatePath("/terapeuta");
  revalidatePath("/terapeuta/agenda");
  return { success: true, aviso: appointment.is_evaluation ? undefined : await avisoSaldoDoPaciente(appointment.patient_id) };
}

/** Saldo do pacote particular depois do check-out. Nunca atrapalha o check-out: qualquer falha vira "sem aviso". */
async function avisoSaldoDoPaciente(patientId: string | null): Promise<string | undefined> {
  if (!patientId) return undefined;
  try {
    const hoje = todayInTimeZone(CLINIC_TIMEZONE);
    const { monthStart } = monthBounds(hoje);
    const saldo = (await carregarSaldos([patientId], monthStart, monthStartOf(addCalendarDays(monthStart, -1)))).get(patientId);
    return saldo ? avisoCheckout(saldo.saldo) : undefined;
  } catch {
    return undefined;
  }
}
