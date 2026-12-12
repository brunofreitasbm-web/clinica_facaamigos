import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { getTherapistPatients } from "@/lib/therapist-patients";
import { TerapeutaPacientesClient } from "./terapeuta-pacientes-client";

export const dynamic = "force-dynamic";

export default async function TerapeutaPacientesPage({
  searchParams,
}: {
  searchParams: Promise<{ therapist?: string }>;
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  const canChooseTherapist = profile?.role === "gestor" || profile?.role === "supervisor";
  if (!profile || (profile.role !== "terapeuta" && !canChooseTherapist)) {
    redirect("/");
  }

  let therapistId = profile.id;
  if (canChooseTherapist) {
    const { therapist: requestedTherapistId } = await searchParams;
    if (requestedTherapistId) therapistId = requestedTherapistId;
  }

  const patients = await getTherapistPatients(supabase, therapistId);

  return (
    <main className="flex flex-1 flex-col pb-20 md:pb-0">
      <PageHeader axisLabel="Terapeuta" title="Meus pacientes" description="" />
      <TerapeutaPacientesClient patients={patients} />
    </main>
  );
}
