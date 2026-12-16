import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/page-container";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { TimeOffManager, type TimeOffRow } from "./time-off-manager";
import { AvailabilityManager, type AvailabilityBlock, type TherapistOption } from "./availability-manager";

export const dynamic = "force-dynamic";

export default async function DisponibilidadePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role && profile.role !== "supervisor" && profile.role !== "gestor") {
      redirect("/supervisao");
    }
  }

  const [{ data: therapists }, { data: blocks }, { data: timeOff }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("role", "terapeuta")
      .eq("hidden_in_app", false)
      .eq("active", true)
      .order("full_name"),
    supabase
      .from("professional_availability")
      .select("id, profile_id, day_of_week, start_time, end_time")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("active", true)
      .order("day_of_week")
      .order("start_time"),
    // Tabela de 20261216120000_professional_time_off.sql — fora dos tipos gerados até regenerar.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as unknown as SupabaseClient<any>)
      .from("professional_time_off")
      .select("id, profile_id, start_date, end_date, start_time, end_time, reason")
      .eq("clinic_id", DEV_CLINIC_ID)
      .gte("end_date", todayInTimeZone(CLINIC_TIMEZONE))
      .order("start_date"),
  ]);

  return (
    <main className="flex flex-1 flex-col">
      <PageHeader
        hideTitle
        title="Disponibilidade dos profissionais"
        description="Dias e horários em que cada terapeuta atende — cadastro exclusivo da supervisão e da gestão; o terapeuta apenas visualiza a própria janela. Um agendamento fora dela é bloqueado automaticamente na recepção, na grade recorrente e no calendário do PTS."
      />
      <PageContainer>
        <p className="mb-4 text-xs">
          <Link href="/supervisao/feriados" className="font-semibold text-chart underline">
            Feriados e fechamentos
          </Link>
        </p>
        <AvailabilityManager
          therapists={(therapists ?? []) as TherapistOption[]}
          blocks={(blocks ?? []) as AvailabilityBlock[]}
        />
        <TimeOffManager therapists={(therapists ?? []) as TherapistOption[]} rows={(timeOff ?? []) as TimeOffRow[]} />
      </PageContainer>
    </main>
  );
}
