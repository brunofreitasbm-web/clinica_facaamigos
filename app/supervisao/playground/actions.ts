"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { todayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { isAllowedVisitDuration, PLAYGROUND_DEFAULT_DURATION } from "@/lib/playground/constants";
import type { ActionResult } from "@/lib/action-result";

const PATH = "/supervisao/playground";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

type VisitInput = { date: string; time: string; durationMin: number };

/** Só gestor e supervisor mexem na agenda e nos locais (a RLS também barra). */
async function requireStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, error: "Sessão expirada. Entre de novo." };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || (profile.role !== "gestor" && profile.role !== "supervisor")) {
    return { ok: false as const, error: "Só a Supervisão pode gerenciar estas avaliações." };
  }
  return { ok: true as const, supabase, userId: user.id };
}

function validateVisit(v: VisitInput, today: string): string | null {
  if (!DATE_RE.test(v.date) || !TIME_RE.test(v.time)) return "Informe data e horário de cada visita.";
  if (v.date < today) return "A data da visita não pode estar no passado.";
  if (!isAllowedVisitDuration(v.durationMin)) return "A duração da visita deve ser de 2 horas.";
  return null;
}

const toIso = (v: { date: string; time: string }) => zonedDateTimeToUtc(v.date, v.time, CLINIC_TIMEZONE).toISOString();

function revalidateLocations() {
  revalidatePath(PATH);
  revalidatePath("/gestor/cadastros/locais-avaliacao");
}

function parseLocation(name: string, placeHint: string) {
  const n = name.trim();
  const h = placeHint.trim();
  if (!n || n.length > 80 || h.length > 160) return null;
  return { name: n, place_hint: h || null };
}

const locationError = (code: string | undefined) =>
  code === "23505" ? "Já existe um local com este nome." : "Não foi possível salvar o local. Tente de novo.";

export async function saveLocation(name: string, placeHint: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const values = parseLocation(name, placeHint);
  if (!values) return { success: false, error: "Informe o nome do local." };

  const { error } = await auth.supabase.from("playground_locations").insert({ clinic_id: DEV_CLINIC_ID, ...values });
  if (error) return { success: false, error: locationError(error.code) };
  revalidateLocations();
  return { success: true };
}

/** Edita nome e referência. A ligação com o PDV (`pos_unit_id`) nunca muda por aqui. */
export async function updateLocation(id: string, name: string, placeHint: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const values = parseLocation(name, placeHint);
  if (!values) return { success: false, error: "Informe o nome do local." };

  const { data, error } = await auth.supabase.from("playground_locations").update(values).eq("id", id).select("id");
  if (error) return { success: false, error: locationError(error.code) };
  if (!data || data.length === 0) return { success: false, error: "Local não encontrado. Atualize a página." };
  revalidateLocations();
  return { success: true };
}

/** Desativado some do agendamento; o histórico fica. */
export async function setLocationActive(id: string, active: boolean): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const { data, error } = await auth.supabase.from("playground_locations").update({ active }).eq("id", id).select("id");
  if (error || !data || data.length === 0) return { success: false, error: "Não foi possível alterar o local." };
  revalidateLocations();
  return { success: true };
}

export async function createSeries(input: {
  patientId: string;
  locationId: string;
  visits: VisitInput[];
  release: boolean;
}): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const { supabase, userId } = auth;

  if (!input.patientId) return { success: false, error: "Escolha a criança." };
  if (!input.locationId) return { success: false, error: "Escolha o local da avaliação." };
  if (input.visits.length < 1) {
    return { success: false, error: "Informe pelo menos 1 visita." };
  }
  const today = todayInTimeZone(CLINIC_TIMEZONE);
  for (const v of input.visits) {
    const problem = validateVisit(v, today);
    if (problem) return { success: false, error: problem };
  }

  // Uma série em andamento por criança.
  const { data: open } = await supabase
    .from("playground_series")
    .select("id")
    .eq("patient_id", input.patientId)
    .in("status", ["rascunho", "liberada"])
    .limit(1);
  if (open && open.length > 0) {
    return { success: false, error: "Esta criança já tem uma avaliação em andamento. Conclua ou cancele a atual." };
  }

  const ordered = [...input.visits].sort((a, b) => toIso(a).localeCompare(toIso(b)));
  const { data: series, error } = await supabase
    .from("playground_series")
    .insert({
      clinic_id: DEV_CLINIC_ID,
      patient_id: input.patientId,
      location_id: input.locationId,
      total_visits: ordered.length,
      status: input.release ? "liberada" : "rascunho",
      released_at: input.release ? new Date().toISOString() : null,
      released_by: input.release ? userId : null,
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !series) return { success: false, error: "Não foi possível criar a avaliação. Tente de novo." };

  const { error: visitsError } = await supabase.from("playground_visits").insert(
    ordered.map((v, i) => ({
      series_id: series.id,
      visit_no: i + 1,
      scheduled_start: toIso(v),
      duration_min: v.durationMin,
    })),
  );
  if (visitsError) {
    await supabase.from("playground_series").delete().eq("id", series.id);
    return { success: false, error: "Não foi possível salvar as visitas. Tente de novo." };
  }

  revalidatePath(PATH);
  return { success: true };
}

/** O OK da Supervisão: a série passa a aparecer para quem avalia. */
export async function releaseSeries(seriesId: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const { error, data } = await auth.supabase
    .from("playground_series")
    .update({ status: "liberada", released_at: new Date().toISOString(), released_by: auth.userId })
    .eq("id", seriesId)
    .eq("status", "rascunho")
    .select("id");
  if (error || !data || data.length === 0) return { success: false, error: "Não foi possível liberar. Atualize a página." };
  revalidatePath(PATH);
  return { success: true };
}

/** Remarca uma visita que ainda não teve nenhuma entrada (nova data e horário). */
export async function rescheduleVisit(visitId: string, date: string, time: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const problem = validateVisit({ date, time, durationMin: PLAYGROUND_DEFAULT_DURATION }, todayInTimeZone(CLINIC_TIMEZONE));
  if (problem) return { success: false, error: problem };

  const { count } = await auth.supabase
    .from("playground_entries")
    .select("id", { count: "exact", head: true })
    .eq("visit_id", visitId);
  if ((count ?? 0) > 0) return { success: false, error: "Esta visita já tem avaliação registrada e não pode ser remarcada." };

  const { data, error } = await auth.supabase
    .from("playground_visits")
    .update({ scheduled_start: toIso({ date, time }), arrived_at: null, left_at: null, cancelled_at: null })
    .eq("id", visitId)
    .select("id");
  if (error || !data || data.length === 0) return { success: false, error: "Não foi possível remarcar." };
  revalidatePath(PATH);
  return { success: true };
}

/** Prorroga a série com mais uma visita (sem limite de visitas). */
export async function extendSeries(
  seriesId: string,
  date: string,
  time: string,
  durationMin: number = PLAYGROUND_DEFAULT_DURATION,
): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const problem = validateVisit({ date, time, durationMin }, todayInTimeZone(CLINIC_TIMEZONE));
  if (problem) return { success: false, error: problem };

  const { data: series } = await auth.supabase
    .from("playground_series")
    .select("id, total_visits, status")
    .eq("id", seriesId)
    .maybeSingle();
  if (!series || series.status !== "liberada") return { success: false, error: "Só dá para prorrogar uma avaliação liberada." };

  const { data: last } = await auth.supabase
    .from("playground_visits")
    .select("visit_no")
    .eq("series_id", seriesId)
    .order("visit_no", { ascending: false })
    .limit(1);
  const nextNo = (last?.[0]?.visit_no ?? series.total_visits) + 1;

  const { error } = await auth.supabase
    .from("playground_visits")
    .insert({ series_id: seriesId, visit_no: nextNo, scheduled_start: toIso({ date, time }), duration_min: durationMin });
  if (error) return { success: false, error: "Não foi possível adicionar a visita." };
  await auth.supabase
    .from("playground_series")
    .update({ total_visits: series.total_visits + 1 })
    .eq("id", seriesId);
  revalidatePath(PATH);
  return { success: true };
}

/** Registra que a operadora abriu o WhatsApp com a confirmação desta visita. */
export async function markConfirmationSent(visitId: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const { error } = await auth.supabase
    .from("playground_visits")
    .update({ confirmation_sent_at: new Date().toISOString() })
    .eq("id", visitId)
    .is("cancelled_at", null);
  if (error) return { success: false, error: "Não foi possível registrar a confirmação. Atualize a página." };
  revalidatePath(PATH);
  return { success: true };
}

/** Remaneja uma avaliação em andamento ou rascunho para outro local ativo. */
export async function relocateSeries(seriesId: string, locationId: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!seriesId || !locationId) return { success: false, error: "Escolha o novo local de avaliação." };

  const { supabase } = auth;
  const [{ data: series }, { data: targetLocation }] = await Promise.all([
    supabase
      .from("playground_series")
      .select("id, location_id, status")
      .eq("id", seriesId)
      .eq("clinic_id", DEV_CLINIC_ID)
      .maybeSingle(),
    supabase
      .from("playground_locations")
      .select("id")
      .eq("id", locationId)
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("active", true)
      .maybeSingle(),
  ]);

  if (!series || !["rascunho", "liberada"].includes(series.status)) {
    return { success: false, error: "Só é possível remanejar avaliações em andamento ou aguardando OK." };
  }
  if (!targetLocation) {
    return { success: false, error: "Local de destino inválido ou desativado." };
  }
  if (series.location_id === targetLocation.id) {
    return { success: true };
  }

  const { error } = await supabase
    .from("playground_series")
    .update({ location_id: targetLocation.id })
    .eq("id", series.id)
    .eq("clinic_id", DEV_CLINIC_ID);
  if (error) return { success: false, error: "Não foi possível remanejar o local. Tente de novo." };

  // Visitas ainda sem chegada voltam a pedir confirmação no novo local.
  await supabase
    .from("playground_visits")
    .update({ confirmation_sent_at: null })
    .eq("series_id", series.id)
    .is("arrived_at", null)
    .is("cancelled_at", null);

  revalidatePath(PATH);
  revalidatePath("/terapeuta");
  return { success: true };
}

/** Tira uma visita da agenda (o X do quadro). Se era a última da avaliação, a avaliação é cancelada junto. */
export async function cancelVisit(visitId: string): Promise<ActionResult> {
  const auth = await requireStaff();
  if (!auth.ok) return { success: false, error: auth.error };
  const { supabase } = auth;

  const { count } = await supabase.from("playground_entries").select("id", { count: "exact", head: true }).eq("visit_id", visitId);
  if ((count ?? 0) > 0) return { success: false, error: "Esta visita já tem avaliação registrada e não pode ser removida." };

  const { data, error } = await supabase
    .from("playground_visits")
    .update({ cancelled_at: new Date().toISOString() })
    .eq("id", visitId)
    .is("cancelled_at", null)
    .select("series_id");
  if (error || !data || data.length === 0) return { success: false, error: "Não foi possível remover. Atualize a página." };

  const seriesId = data[0]!.series_id;
  const { count: remaining } = await supabase
    .from("playground_visits")
    .select("id", { count: "exact", head: true })
    .eq("series_id", seriesId)
    .is("cancelled_at", null);
  if ((remaining ?? 0) === 0) {
    await supabase.from("playground_series").update({ status: "cancelada" }).eq("id", seriesId).in("status", ["rascunho", "liberada"]);
  }
  revalidatePath(PATH);
  return { success: true };
}
