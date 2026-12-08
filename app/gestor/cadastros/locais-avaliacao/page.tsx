import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { LocationsPanel } from "@/app/supervisao/playground/locations-panel";

export const dynamic = "force-dynamic";

export default async function LocaisAvaliacaoPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("playground_locations")
    .select("id, name, place_hint, active")
    .eq("clinic_id", DEV_CLINIC_ID)
    .order("name");
  return (
    <section className="flex flex-col gap-4">
      <h2 className="m-0">Locais de avaliação</h2>
      <LocationsPanel locations={data ?? []} />
    </section>
  );
}
