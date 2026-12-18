"use server";

import { lockOn } from "@/lib/locks-server";
import { requireStaff } from "@/lib/require-staff";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { zonedDateTimeToUtc, nextCalendarDay } from "@/lib/timezone";
import { normalizeSearchText } from "@/lib/text-normalize";
import { GRID_EXCLUDED_STATUSES } from "@/lib/appointment-status-style";
import {
  getEvaluationCalendarAppointments,
  getEvaluationOffers,
  getEvaluationPool,
  getSchedulingGates,
  type EvaluationBookInput,
  type EvaluationCalendarAppointment,
  type EvaluationOfferItem,
  type EvaluationPoolItem,
} from "@/lib/evaluation-agenda";
import { getActiveOfferForAppointment, reofferAfterRejection } from "@/lib/evaluation-offer";
import { revalidatePath } from "next/cache";
import { scheduleEvaluation } from "@/app/recepcao/pacientes/[id]/stage-actions";
import { rescheduleAppointmentAction } from "@/app/recepcao/agenda/session-actions";
import { sendEvaluationConfirmationNotification } from "@/lib/evaluation-confirmation";
import { sendPatientFeedbackConfirmationNotification } from "@/lib/patient-feedback-confirmation";
import { findValidPsychologyAuthorizationId } from "@/lib/active-authorization";
import { allocateEvaluator } from "@/lib/evaluation-allocation";
import { computeEvaluationOfferSlots } from "@/lib/evaluation-offer-slots";
import { loadClinicCalendar } from "@/lib/clinic-calendar";
import type { ClinicClosure } from "@/lib/clinic-calendar-pure";

type ActionResult =
  | { success: true; requiresFamilyNotice?: boolean; /** Algo secundário falhou (ex.: convite da pré-anamnese), mas a ação principal valeu. */ warning?: string }
  | { success: false; error: string };

/** Duração fixa de toda 1ª avaliação/anamnese — mesma convenção usada em scheduleEvaluation e nos bots de WhatsApp. */
const EVALUATION_DURATION_MINUTES = 50;

export async function getEvaluationCalendarWeekAction(
  weekStartDateStr: string,
): Promise<
  { success: true; appointments: EvaluationCalendarAppointment[]; closures: ClinicClosure[] } | { success: false; error: string }
> {
  try {
    const supabase = await createClient();
    const weekStartIso = zonedDateTimeToUtc(weekStartDateStr, "00:00", CLINIC_TIMEZONE).toISOString();
    // Semana de agendamento vai de Segunda a Sábado (horário comercial inclui
    // sábado de manhã) — fim exclusivo é o Domingo, Segunda + 6 dias.
    let weekEndDateStr = weekStartDateStr;
    for (let i = 0; i < 6; i++) weekEndDateStr = nextCalendarDay(weekEndDateStr);
    const weekEndIso = zonedDateTimeToUtc(weekEndDateStr, "00:00", CLINIC_TIMEZONE).toISOString();
    const [appointments, calendar] = await Promise.all([
      getEvaluationCalendarAppointments(supabase, weekStartIso, weekEndIso),
      loadClinicCalendar(supabase, weekStartDateStr, weekEndDateStr),
    ]);
    return { success: true, appointments, closures: calendar.closures };
  } catch {
    return { success: false, error: "Não foi possível carregar a semana." };
  }
}

export type AnamneseSearchHit = {
  id: string;
  patientName: string;
  guardianName: string | null;
  startsAt: string;
  therapistName: string;
  status: string;
};

/** Busca omni na Agenda de Anamnese: nome da criança, responsável, telefone ou CPF → data do agendamento. */
export async function searchAnamneseAppointmentsAction(
  query: string,
): Promise<{ success: true; hits: AnamneseSearchHit[] } | { success: false; error: string }> {
  try {
    const staff = await requireStaff(["supervisor"]);
    if (!staff.ok) return { success: false, error: staff.error };
    const q = normalizeSearchText(query);
    const digits = query.replace(/\D/g, "");
    if (q.length < 2) return { success: true, hits: [] };

    const supabase = await createClient();
    // Último ano + futuro, sem os cancelados: cobre o que a equipe procura no dia a dia.
    const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await supabase
      .from("appointments")
      .select("id, starts_at, status, patient_id, patients(full_name), therapist:profiles!therapist_id(full_name)")
      .or("is_evaluation.eq.true,is_family_meeting.eq.true,is_patient_feedback.eq.true")
      .gte("starts_at", since)
      .not("status", "in", `(${GRID_EXCLUDED_STATUSES.join(",")})`)
      .order("starts_at", { ascending: false })
      .limit(1000);
    const rows = data ?? [];
    const patientIds = [...new Set(rows.map((r) => r.patient_id))];
    const { data: guardians } = patientIds.length
      ? await supabase.from("guardians").select("patient_id, full_name, phone_digits, cpf").in("patient_id", patientIds)
      : { data: [] };
    const byPatient = new Map<string, NonNullable<typeof guardians>>();
    for (const g of guardians ?? []) byPatient.set(g.patient_id, [...(byPatient.get(g.patient_id) ?? []), g]);

    const hits: AnamneseSearchHit[] = [];
    for (const r of rows) {
      const patient = Array.isArray(r.patients) ? r.patients[0] : r.patients;
      const therapist = Array.isArray(r.therapist) ? r.therapist[0] : r.therapist;
      const gs = byPatient.get(r.patient_id) ?? [];
      const nameMatch = normalizeSearchText(patient?.full_name ?? "").includes(q);
      const guardian = gs.find(
        (g) =>
          normalizeSearchText(g.full_name).includes(q) ||
          (digits.length >= 4 && ((g.phone_digits ?? "").includes(digits) || (g.cpf ?? "").replace(/\D/g, "").includes(digits))),
      );
      if (!nameMatch && !guardian) continue;
      hits.push({
        id: r.id,
        patientName: patient?.full_name ?? "—",
        guardianName: (guardian ?? gs[0])?.full_name ?? null,
        startsAt: r.starts_at,
        therapistName: therapist?.full_name ?? "—",
        status: r.status,
      });
      if (hits.length >= 20) break;
    }
    return { success: true, hits };
  } catch {
    return { success: false, error: "Não foi possível buscar agora. Tente de novo." };
  }
}

export type PendingConfirmationItem = {
  appointmentId: string;
  patientId: string;
  patientName: string;
  startsAt: string;
  endsAt: string;
  therapistId: string;
  therapistName: string;
  roomId: string;
  roomName: string;
  offerId?: string;
  isPatientFeedback?: boolean;
};

export async function getPendingConfirmationsAction(): Promise<
  { success: true; pending: PendingConfirmationItem[] } | { success: false; error: string }
> {
  try {
    const staff = await requireStaff(["supervisor"]);
    if (!staff.ok) return { success: false, error: staff.error };
    const admin = createAdminClient();
    const { data: appointments, error } = await admin
      .from("appointments")
      .select("id, patient_id, therapist_id, room_id, starts_at, ends_at, is_provisional, is_patient_feedback, patients(full_name), therapist:profiles!therapist_id(full_name), rooms(name)")
      .eq("is_provisional", true)
      .or("is_evaluation.eq.true,is_patient_feedback.eq.true")
      // Só o que ainda espera o OK: avaliação já realizada/em atendimento/falta
      // mantém is_provisional=true (guard de autorização no checkout) mas não é pendência.
      .not("status", "in", "(cancelada_familia,cancelada_terapeuta,cancelada_clinica,remarcada,realizada,em_atendimento,falta_familia,falta_terapeuta)")
      .is("checkin_at", null)
      .is("confirmed_at", null)
      .order("starts_at", { ascending: true });

    if (error) {
      console.error("[getPendingConfirmationsAction] error:", error);
      return { success: true, pending: [] };
    }

    const apptIds = (appointments ?? []).map((a) => a.id);
    let offerByAppt = new Map<string, string>();
    if (apptIds.length > 0) {
      const { data: offers } = await (admin as unknown as { from: (table: string) => any })
        .from("evaluation_offers")
        .select("id, appointment_id")
        .in("appointment_id", apptIds)
        .eq("status", "aguardando_supervisor");
      if (offers) {
        offerByAppt = new Map(offers.map((o: { id: string; appointment_id: string }) => [o.appointment_id, o.id]));
      }
    }

    const pending: PendingConfirmationItem[] = (appointments ?? []).map((a: any) => {
      const patient = Array.isArray(a.patients) ? a.patients[0] : a.patients;
      const therapist = Array.isArray(a.therapist) ? a.therapist[0] : a.therapist;
      const room = Array.isArray(a.rooms) ? a.rooms[0] : a.rooms;
      return {
        appointmentId: a.id,
        patientId: a.patient_id,
        patientName: patient?.full_name ?? "Paciente",
        startsAt: a.starts_at,
        endsAt: a.ends_at,
        therapistId: a.therapist_id,
        therapistName: therapist?.full_name ?? "Avaliador",
        roomId: a.room_id,
        roomName: room?.name ?? "Sala",
        offerId: offerByAppt.get(a.id),
        isPatientFeedback: Boolean(a.is_patient_feedback),
      };
    });

    return { success: true, pending };
  } catch (err) {
    console.error("[getPendingConfirmationsAction] unexpected error:", err);
    return { success: false, error: "Não foi possível carregar as confirmações pendentes." };
  }
}

export async function getEvaluationPoolAction(): Promise<
  { success: true; pool: EvaluationPoolItem[]; offers: EvaluationOfferItem[]; pendingConfirmations: PendingConfirmationItem[] } | { success: false; error: string }
> {
  try {
    // getEvaluationPool lê com o client admin (nomes e telefones): só supervisão e gestor.
    const staff = await requireStaff(["supervisor"]);
    if (!staff.ok) return { success: false, error: staff.error };
    const supabase = await createClient();
    const [pool, offers, pendingRes] = await Promise.all([
      getEvaluationPool(supabase, DEV_CLINIC_ID),
      getEvaluationOffers(supabase),
      getPendingConfirmationsAction(),
    ]);
    return {
      success: true,
      pool,
      offers,
      pendingConfirmations: pendingRes.success ? pendingRes.pending : [],
    };
  } catch {
    return { success: false, error: "Não foi possível carregar a fila de agendamento." };
  }
}

export type TherapistAvailabilityBlock = { dayOfWeek: number; startTime: string; endTime: string };

/**
 * Janelas de disponibilidade cadastradas (professional_availability,
 * 20260909220000_professional_availability.sql) de TODOS os avaliadores ativos
 * — mesma tabela que já bloqueia agendamento fora do expediente no banco via
 * appointments_availability_guard. A grade pinta como livre o que algum
 * avaliador cobre (união das janelas); a escolha de quem atende é do servidor
 * (allocateEvaluator). Avaliador sem janela cadastrada não atende e não pinta.
 */
export async function getEvaluatorsAvailabilityAction(): Promise<
  { success: true; blocks: TherapistAvailabilityBlock[] } | { success: false; error: string }
> {
  try {
    const supabase = await createClient();
    const { data: evaluators, error: evaluatorsErr } = await supabase
      .from("profiles")
      .select("id")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("is_evaluator", true)
      .eq("active", true);
    if (evaluatorsErr) return { success: false, error: "Não foi possível carregar a disponibilidade dos avaliadores." };

    const ids = (evaluators ?? []).map((e) => e.id);
    if (ids.length === 0) return { success: true, blocks: [] };

    const { data, error } = await supabase
      .from("professional_availability")
      .select("profile_id, day_of_week, start_time, end_time")
      .in("profile_id", ids)
      .eq("active", true);
    if (error) return { success: false, error: "Não foi possível carregar a disponibilidade dos avaliadores." };

    return {
      success: true,
      blocks: (data ?? []).map((b) => ({ dayOfWeek: b.day_of_week, startTime: b.start_time, endTime: b.end_time })),
    };
  } catch {
    return { success: false, error: "Não foi possível carregar a disponibilidade dos avaliadores." };
  }
}

/**
 * Agenda a 1ª avaliação. O avaliador NÃO vem do cliente: o servidor escolhe
 * (allocateEvaluator) entre os livres naquele horário, o de menor carga na semana.
 */
export async function scheduleFromPoolAction(
  bookInput: EvaluationBookInput,
  roomId: string,
  date: string,
  time: string,
  /** Avaliador escolhido na tela; vazio = o sistema escolhe (livre e com menos avaliações na semana). */
  chosenTherapistId = "",
): Promise<ActionResult> {
  if (!roomId || !date || !time) {
    return { success: false, error: "Selecione a sala antes de agendar." };
  }

  const startsAt = zonedDateTimeToUtc(date, time, CLINIC_TIMEZONE);
  const endsAt = new Date(startsAt.getTime() + EVALUATION_DURATION_MINUTES * 60_000);

  const startMin = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  let therapistId: string | null;
  try {
    if (chosenTherapistId) {
      // Escolha manual da supervisora: só vale para avaliador ativo da clínica.
      const { data: chosen } = await createAdminClient()
        .from("profiles")
        .select("id")
        .eq("id", chosenTherapistId)
        .eq("clinic_id", DEV_CLINIC_ID)
        .eq("is_evaluator", true)
        .eq("active", true)
        .maybeSingle();
      therapistId = chosen?.id ?? null;
      if (!therapistId) return { success: false, error: "Terapeuta não encontrado. Escolha outro na lista." };
    } else {
      therapistId = await allocateEvaluator(createAdminClient(), DEV_CLINIC_ID, date, startMin, startMin + EVALUATION_DURATION_MINUTES);
    }
  } catch {
    return { success: false, error: "Não foi possível verificar a agenda dos avaliadores. Tente de novo." };
  }
  if (!therapistId) {
    return { success: false, error: "Nenhum avaliador livre nesse horário. Escolha outro." };
  }

  if (bookInput.origin === "presencial") {
    // Paciente que veio de contato de documentos só agenda com o "ok" da
    // Recepção (linha do tempo da Fila de pendências) — a fila lateral já
    // esconde o arraste, mas quem manda é o servidor.
    const gate = (await getSchedulingGates(await createClient(), [bookInput.patientId])).get(bookInput.patientId);
    if (gate && gate !== "habilitado" && (await lockOn(await createClient(), "pronto_para_agendar"))) {
      return { success: false, error: "A Recepção ainda não habilitou este paciente para agendamento (autorização do plano pendente)." };
    }

    const formData = new FormData();
    formData.set("therapist_id", therapistId);
    formData.set("room_id", roomId);
    formData.set("date", date);
    formData.set("time", time);
    return scheduleEvaluation(bookInput.patientId, formData);
  }

  const admin = createAdminClient();
  const rpcName = bookInput.origin === "whatsapp_anamnese" ? "book_anamnesis_slot_atomic" : "book_intake_lead_slot_atomic";
  const rpcArgs =
    bookInput.origin === "whatsapp_anamnese"
      ? {
          p_request_id: bookInput.requestId,
          p_therapist_id: therapistId,
          p_room_id: roomId,
          p_starts_at: startsAt.toISOString(),
          p_ends_at: endsAt.toISOString(),
        }
      : {
          p_lead_id: bookInput.leadId,
          p_therapist_id: therapistId,
          p_room_id: roomId,
          p_starts_at: startsAt.toISOString(),
          p_ends_at: endsAt.toISOString(),
        };

  const res = await (admin as any).rpc(rpcName, rpcArgs);
  const data = res?.data;
  const error = res?.error;

  if (error) {
    return { success: false, error: "Não foi possível agendar. Tente de novo." };
  }
  if (!data?.success) {
    return { success: false, error: data?.error ?? "Não foi possível agendar." };
  }

  const notice = await sendEvaluationConfirmationNotification({
    bookInput,
    therapistId,
    roomId,
    date,
    time,
  });

  return notice.sent ? { success: true } : { success: true, warning: notice.reason };
}

/**
 * Supervisão recusa o horário que o responsável escolheu na oferta
 * automática: libera a vaga, a oferta volta a "escolha" e o responsável
 * recebe uma lista nova.
 */
export async function rejectEvaluationOfferAction(appointmentId: string): Promise<ActionResult> {
  const auth = await requireManager();
  if ("error" in auth) return { success: false, error: auth.error };

  const offer = await getActiveOfferForAppointment(appointmentId);
  if (!offer) return { success: false, error: "Este agendamento não veio da oferta automática por WhatsApp." };

  const admin = createAdminClient();
  const { data: rpc, error: rpcErr } = await admin.rpc("reject_evaluation_offer" as never, { p_offer_id: offer.id } as never);
  const res = rpc as { success?: boolean; error?: string } | null;
  if (rpcErr || !res?.success) return { success: false, error: res?.error ?? "Não foi possível recusar o horário." };

  const reoffer = await reofferAfterRejection(offer.id);
  revalidatePath("/supervisao");
  return reoffer.success
    ? { success: true }
    : { success: false, error: `Horário liberado, mas a nova lista não foi enviada: ${reoffer.error ?? "erro desconhecido"}` };
}

/**
 * Sugestão de data para o agendamento manual: o primeiro horário vago a partir
 * de AMANHÃ (mesma regra da oferta do bot — lib/evaluation-offer-slots.ts),
 * respeitando disponibilidade, feriados e fechamentos. O avaliador é escolhido
 * no agendamento (allocateEvaluator), então a sugestão vale para qualquer um.
 * Só sugere: quem confirma é a supervisão no diálogo.
 */
export async function suggestNearestEvaluationSlotAction(): Promise<
  { success: true; date: string; time: string; label: string } | { success: false; error: string }
> {
  const auth = await requireManager();
  if ("error" in auth) return { success: false, error: auth.error };

  try {
    const slots = await computeEvaluationOfferSlots(createAdminClient(), DEV_CLINIC_ID, { page: 0 });
    const first = slots[0];
    if (!first) return { success: false, error: "Sem horário vago nos próximos 21 dias." };
    const [date, fullTime] = new Date(first.starts_at).toLocaleString("sv-SE", { timeZone: CLINIC_TIMEZONE }).split(" ");
    return { success: true, date, time: fullTime.slice(0, 5), label: first.label };
  } catch {
    return { success: false, error: "Não foi possível calcular a sugestão agora." };
  }
}

export async function rescheduleEvaluationAction(appointmentId: string, date: string, time: string, durationMinutes: number): Promise<ActionResult> {
  const supabase = await createClient();

  const { data: appointment, error: fetchError } = await supabase
    .from("appointments")
    .select("patient_id")
    .eq("id", appointmentId)
    .maybeSingle();

  if (fetchError || !appointment) {
    return { success: false, error: "Não foi possível localizar a avaliação para reagendar." };
  }

  const startsAt = zonedDateTimeToUtc(date, time, CLINIC_TIMEZONE);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
  const result = await rescheduleAppointmentAction(appointmentId, startsAt.toISOString(), endsAt.toISOString());

  if (!result.success) return result;

  // Reagendamento feito pelo Supervisor NÃO dispara WhatsApp automático pro
  // responsável (diferente do agendamento inicial) — o Supervisor precisa
  // avaliar o motivo da mudança antes de avisar a família, então a UI só
  // mostra um lembrete flutuante pedindo pra avisar manualmente.
  return { success: true, requiresFamilyNotice: Boolean(appointment.patient_id) };
}

export async function updateEvaluationAppointmentAction({
  appointmentId,
  date,
  time,
  roomId,
  durationMinutes = EVALUATION_DURATION_MINUTES,
  keepStatus = false,
}: {
  appointmentId: string;
  date: string;
  time: string;
  roomId: string;
  durationMinutes?: number;
  /** Sessão comum: mantém status e cancelamento como estão (só avaliação volta para "agendada"). */
  keepStatus?: boolean;
}): Promise<ActionResult> {
  const supabase = await createClient();

  if (!appointmentId || !date || !time || !roomId) {
    return { success: false, error: "Preencha data, horário e sala." };
  }

  const startsAt = zonedDateTimeToUtc(date, time, CLINIC_TIMEZONE);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  const { error } = await supabase
    .from("appointments")
    .update({
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      room_id: roomId,
      ...(keepStatus ? {} : { status: "agendada", cancelled_at: null, cancel_reason: null }),
    })
    .eq("id", appointmentId);

  if (error) {
    if (error.code === "23P01") {
      return { success: false, error: "Sala ou terapeuta já tem sessão nesse horário." };
    }
    return { success: false, error: "Não foi possível atualizar o agendamento." };
  }

  return { success: true };
}

export async function cancelEvaluationAppointmentAction(
  appointmentId: string,
  reason: string = "Desmarcado pelo supervisor no calendário",
): Promise<ActionResult> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("appointments")
    .update({
      status: "cancelada_clinica",
      cancelled_at: new Date().toISOString(),
      cancel_reason: reason,
    })
    .eq("id", appointmentId);

  if (error) {
    return { success: false, error: "Não foi possível desmarcar o agendamento." };
  }

  return { success: true };
}

/** Só supervisão/gestão confirma ou recusa horário de 1ª avaliação (o middleware já limita /supervisao; aqui a mensagem chega na tela). */
async function requireManager(): Promise<{ userId: string } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Faça login de novo." };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role && profile.role !== "supervisor" && profile.role !== "gestor") {
    return { error: "Somente supervisão ou gestão pode confirmar agendamentos." };
  }
  return { userId: user.id };
}

export async function confirmEvaluationAppointmentAction(appointmentId: string): Promise<ActionResult> {
  const auth = await requireManager();
  if ("error" in auth) return { success: false, error: auth.error };

  const admin = createAdminClient();

  const { data: appointment, error: fetchErr } = await admin
    .from("appointments")
    .select("id, patient_id, therapist_id, room_id, starts_at, ends_at, is_provisional, is_patient_feedback, status, checkin_at")
    .eq("id", appointmentId)
    .maybeSingle();

  if (fetchErr || !appointment) {
    return { success: false, error: "Agendamento não encontrado." };
  }

  // Avaliação que já aconteceu não se "confirma": sobrescrever o status reabria
  // o agendamento e mandava aviso de confirmação à família depois do atendimento.
  if (appointment.status === "realizada" || appointment.checkin_at) {
    revalidatePath("/supervisao");
    return { success: false, error: "Este atendimento já foi realizado; não precisa de confirmação." };
  }

  const [date, fullTime] = new Date(appointment.starts_at)
    .toLocaleString("sv-SE", { timeZone: CLINIC_TIMEZONE })
    .split(" ");
  const time = fullTime.slice(0, 5);

  // Horário escolhido pelo responsável na oferta automática: a RPC confirma
  // appointment e oferta juntos.
  const offer = await getActiveOfferForAppointment(appointmentId);
  if (offer) {
    const { data: rpc, error: rpcErr } = await admin.rpc(
      "confirm_evaluation_offer" as never,
      { p_offer_id: offer.id, p_confirmed_by: auth.userId } as never,
    );
    const res = rpc as { success?: boolean; error?: string } | null;
    if (rpcErr || !res?.success) {
      return { success: false, error: res?.error ?? "Não foi possível confirmar o agendamento." };
    }
  } else {
    const { error: updateErr } = await admin
      .from("appointments")
      .update({
        is_provisional: appointment.is_patient_feedback ? true : false,
        confirmed_at: new Date().toISOString(),
        confirmed_via: "whatsapp_supervisor_ok",
        status: "confirmada",
      })
      .eq("id", appointmentId);

    if (updateErr) {
      return { success: false, error: "Não foi possível confirmar o agendamento." };
    }
  }

  if (appointment.is_patient_feedback) {
    // Devolutiva consome sessão de Psicologia se houver guia vigente com saldo, sem bloquear se não houver.
    const psychologyAuthId = await findValidPsychologyAuthorizationId(admin, appointment.patient_id, date);
    if (psychologyAuthId) {
      await admin
        .from("appointments")
        .update({ authorization_id: psychologyAuthId, is_provisional: false })
        .eq("id", appointmentId);
    }

    const fbNotice = await sendPatientFeedbackConfirmationNotification({
      patientId: appointment.patient_id,
      supervisorId: appointment.therapist_id,
      roomId: appointment.room_id,
      date,
      time,
    });
    const warning = fbNotice?.success === false ? fbNotice.error : undefined;
    revalidatePath("/supervisao");
    return { success: true, warning };
  }

  // Disparar WhatsApp com a confirmação final (já com as orientações). É a mensagem final:
  // sem convite/botões de pré-anamnese (fluxo descontinuado).
  const notice = await sendEvaluationConfirmationNotification({
    patientId: appointment.patient_id,
    therapistId: appointment.therapist_id,
    roomId: appointment.room_id,
    date,
    time,
    appointmentId,
  });

  const warning: string | undefined = notice.sent ? undefined : notice.reason;

  revalidatePath("/supervisao");
  return { success: true, warning };
}

