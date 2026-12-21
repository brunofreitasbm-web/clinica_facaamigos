"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";
import { adminBroadcastAuthorDeps, ensureBroadcastAuthor } from "@/lib/mural-author";
import { nextTuesdayAt10 } from "@/lib/mural-broadcast-pure";
import { normalizePollOptions } from "@/lib/mural-poll-pure";
import { scheduleSuggestedBroadcasts } from "@/lib/mural-calendar";
import { SUGGESTED_TRACK, TRACK_DEFAULT_GAP_DAYS } from "@/lib/mural-trilha";
import { runBroadcastRound } from "@/lib/mural-broadcast-run";

/** A tela vive no gestor e na supervisão (app/supervisao/mural reexporta a página). */
function revalidateMural() {
  revalidatePath("/gestor/mural");
  revalidatePath("/supervisao/mural");
}

type Result = { success: true; message?: string } | { success: false; error: string };

const MAX_BODY = 1000;
const NO_FAMILY_HINT = "Nenhuma família elegível ainda. Peça aos responsáveis para aceitar o termo no portal.";

/** A tabela nova ainda não está em lib/database.types.ts. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = any;

async function clinicOf(userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("clinic_id").eq("id", userId).maybeSingle();
  return data?.clinic_id ?? null;
}

/** "2027-01-12T10:00" (horário de Belém, UTC-3) vira instante. */
function parseBelem(local: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = new Date(`${local}:00-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function titleFrom(body: string): string {
  const oneLine = body.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}...` : oneLine;
}

export async function createBroadcast(formData: FormData): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { success: false, error: "Escreva o texto da publicação." };
  if (body.length > MAX_BODY) return { success: false, error: `O texto passou de ${MAX_BODY} letras. Encurte e tente de novo.` };
  const inTrack = formData.get("mode") === "trilha";
  let when: Date | null = null;
  let gapDays: number | null = null;
  if (inTrack) {
    gapDays = Number(formData.get("gap_days") ?? TRACK_DEFAULT_GAP_DAYS);
    if (!Number.isInteger(gapDays) || gapDays < 0 || gapDays > 60) {
      return { success: false, error: "Escolha de 0 a 60 dias depois do post anterior." };
    }
  } else {
    when = parseBelem(String(formData.get("scheduled_for") ?? ""));
    if (!when) return { success: false, error: "Escolha o dia e a hora da publicação." };
    if (when.getTime() <= Date.now()) return { success: false, error: "Escolha um dia e hora que ainda não passou." };
  }

  let pollOptions: string[] | null = null;
  if (formData.get("poll") === "on") {
    const parsed = normalizePollOptions(formData.getAll("option").map((o) => String(o)));
    if (!parsed.ok) return { success: false, error: parsed.error };
    pollOptions = parsed.options;
  }

  const clinicId = await clinicOf(staff.userId);
  if (!clinicId) return { success: false, error: "Não encontramos a clínica do seu usuário. Entre de novo." };

  try {
    await ensureBroadcastAuthor(adminBroadcastAuthorDeps(createAdminClient(), clinicId));
  } catch (err) {
    console.error("[Mural] autor dedicado:", err);
    return { success: false, error: "Não foi possível preparar o autor das publicações. Tente de novo." };
  }

  const supabase = (await createClient()) as AnyDb;
  const trackPosition = inTrack ? (await lastTrackPosition(supabase)) + 1 : null;
  const { error } = await supabase.from("family_broadcasts").insert({
    clinic_id: clinicId,
    title: titleFrom(body),
    body,
    poll_options: pollOptions,
    scheduled_for: (when ?? new Date()).toISOString(),
    track_position: trackPosition,
    track_gap_days: gapDays,
    created_by: staff.userId,
  });
  if (error) return { success: false, error: "Não foi possível salvar a publicação. Tente de novo." };

  revalidateMural();
  return { success: true };
}

/** Maior número da trilha da clínica do gestor (a RLS limita à clínica); 0 sem trilha. */
async function lastTrackPosition(supabase: AnyDb): Promise<number> {
  const { data } = await supabase
    .from("family_broadcasts")
    .select("track_position")
    .not("track_position", "is", null)
    .order("track_position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.track_position as number | undefined) ?? 0;
}

/** Acrescenta os 9 posts sugeridos no fim da trilha, pausados: nada sai antes de o gestor ativar. */
export async function loadSuggestedTrack(): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const clinicId = await clinicOf(staff.userId);
  if (!clinicId) return { success: false, error: "Não encontramos a clínica do seu usuário. Entre de novo." };

  const supabase = (await createClient()) as AnyDb;
  const { count } = await supabase
    .from("family_broadcasts")
    .select("id", { count: "exact", head: true })
    .not("track_position", "is", null);
  if ((count ?? 0) > 0) return { success: false, error: "A trilha já tem posts. Atualize a tela." };

  try {
    await ensureBroadcastAuthor(adminBroadcastAuthorDeps(createAdminClient(), clinicId));
  } catch (err) {
    console.error("[Mural] autor dedicado:", err);
    return { success: false, error: "Não foi possível preparar o autor das publicações. Tente de novo." };
  }

  const now = new Date().toISOString();
  const rows = SUGGESTED_TRACK.map((t) => ({
    clinic_id: clinicId,
    title: titleFrom(t.body),
    body: t.body,
    poll_options: t.options ? [...t.options] : null,
    scheduled_for: now,
    status: "pausada",
    track_position: t.position,
    track_gap_days: t.gapDays,
    created_by: staff.userId,
  }));
  const { error } = await supabase.from("family_broadcasts").insert(rows);
  if (error) return { success: false, error: "Não foi possível carregar a trilha. Tente de novo." };

  revalidateMural();
  return { success: true, message: `${rows.length} posts na trilha, pausados. Confira os textos e toque em "Ativar a trilha".` };
}

/** Ativa todos os posts pausados da trilha. A partir da próxima rodada, cada família recebe o próximo número. */
export async function activateTrack(): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const supabase = (await createClient()) as AnyDb;
  const { data, error } = await supabase
    .from("family_broadcasts")
    .update({ status: "agendada" })
    .not("track_position", "is", null)
    .eq("status", "pausada")
    .select("id");
  if (error) return { success: false, error: "Não foi possível ativar a trilha. Tente de novo." };

  revalidateMural();
  return {
    success: true,
    message: `${data?.length ?? 0} posts ativos. Cada família recebe o próximo número no próximo dia útil às 10h.`,
  };
}

export async function setBroadcastPaused(id: string, paused: boolean): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const supabase = (await createClient()) as AnyDb;
  const { data, error } = await supabase
    .from("family_broadcasts")
    .update({ status: paused ? "pausada" : "agendada" })
    .eq("id", id)
    .in("status", ["agendada", "pausada"])
    .select("id");
  if (error || !data?.length) return { success: false, error: "Não foi possível alterar esta publicação. Atualize a tela e tente de novo." };

  revalidateMural();
  return { success: true };
}

/** Marca a campanha como vencida e roda a rodada de publicação na hora (post + e-mail de aviso). */
export async function publishBroadcastNow(id: string): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const supabase = (await createClient()) as AnyDb;
  const { data, error } = await supabase
    .from("family_broadcasts")
    .update({ status: "agendada", scheduled_for: new Date().toISOString() })
    .eq("id", id)
    .is("track_position", null) // a trilha anda pelo intervalo de cada família, não por data
    .in("status", ["agendada", "pausada"])
    .select("id");
  if (error || !data?.length) return { success: false, error: "Esta publicação não pode mais ser enviada. Atualize a tela." };

  const round = await runBroadcastRound();
  revalidateMural();
  if (!round.ok) return { success: false, error: "A publicação ficou na fila e sai na próxima rodada. Tente de novo em instantes." };
  if (round.published === 0) return { success: true, message: NO_FAMILY_HINT };
  return { success: true, message: `Publicado para ${round.published} famílias.` };
}

/** Carrega as 12 publicações sugeridas, uma por semana a partir da próxima terça às 10h. Só com a biblioteca vazia. */
export async function loadSuggestedCalendar(): Promise<Result> {
  const staff = await requireStaff(["gestor", "supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };

  const clinicId = await clinicOf(staff.userId);
  if (!clinicId) return { success: false, error: "Não encontramos a clínica do seu usuário. Entre de novo." };

  const supabase = (await createClient()) as AnyDb;
  const { count } = await supabase.from("family_broadcasts").select("id", { count: "exact", head: true });
  if ((count ?? 0) > 0) return { success: false, error: "A biblioteca já tem publicações. Atualize a tela." };

  try {
    await ensureBroadcastAuthor(adminBroadcastAuthorDeps(createAdminClient(), clinicId));
  } catch (err) {
    console.error("[Mural] autor dedicado:", err);
    return { success: false, error: "Não foi possível preparar o autor das publicações. Tente de novo." };
  }

  const rows = scheduleSuggestedBroadcasts(nextTuesdayAt10(new Date())).map((b) => ({
    ...b,
    clinic_id: clinicId,
    created_by: staff.userId,
  }));
  const { error } = await supabase.from("family_broadcasts").insert(rows);
  if (error) return { success: false, error: "Não foi possível carregar o calendário. Tente de novo." };

  revalidateMural();
  return { success: true, message: "15 publicações agendadas: 12 recados às terças e 3 enquetes às quintas, sempre às 10h." };
}
