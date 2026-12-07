import type { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { AbaClassOption } from "@/lib/aba-training";

export type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

export async function loadHomeCatalog(supabase: SupabaseServer) {
  const [
    { data: rooms },
    { data: patients },
    { data: therapists },
    { data: appointmentTypeRows },
    { data: abaClassRows },
  ] = await Promise.all([
    supabase.from("rooms").select("id, name").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    supabase.from("patients").select("id, full_name").eq("clinic_id", DEV_CLINIC_ID).order("full_name"),
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true)
      .order("full_name"),
    supabase
      .from("appointment_types")
      .select("id, name, duration_minutes, aba_role, sessions_consumed")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("active", true)
      .order("name"),
    supabase
      .from("aba_training_classes")
      .select("id, room_id, day_of_week, start_time, rooms(name, capacity)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("active", true)
      .order("day_of_week", { ascending: true })
      .order("start_time", { ascending: true }),
  ]);

  const appointmentTypes = (appointmentTypeRows ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    durationMinutes: t.duration_minutes,
    abaRole: t.aba_role,
  }));

  // Treino ABA (supabase/migrations/20260910020000_aba_training.sql): as
  // guias que formam o bolso são os tipos marcados `aba_role='pool'` e o
  // tamanho do bloco é `sessions_consumed` do tipo 'treino' — nada disso é
  // constante no código, então vem do mesmo SELECT do catálogo.
  const abaPoolProcedureCodes = (appointmentTypeRows ?? [])
    .filter((t) => t.aba_role === "pool")
    .map((t) => t.name);
  const abaSessionsPerBlock =
    (appointmentTypeRows ?? []).find((t) => t.aba_role === "treino")?.sessions_consumed ?? 3;

  const abaClasses: AbaClassOption[] = (abaClassRows ?? []).map((c) => {
    const room = c.rooms as unknown as { name: string; capacity: number } | null;
    return {
      id: c.id,
      roomId: c.room_id,
      roomName: room?.name ?? "Sala",
      capacity: room?.capacity ?? 0,
      dayOfWeek: c.day_of_week,
      startTime: c.start_time,
    };
  });

  return { rooms, patients, therapists, appointmentTypes, abaPoolProcedureCodes, abaSessionsPerBlock, abaClasses };
}
