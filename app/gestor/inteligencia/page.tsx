import { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getInteligenciaMetrics } from "./data";
import { getDashboardMetrics } from "./operacional/data";
import { getOperacionalBaseline } from "./operacional/baseline";
import { getInteligenciaBaseline } from "./baseline";
import { InteligenciaClient } from "./_components/inteligencia-client";

export const dynamic = "force-dynamic";

interface InteligenciaPageProps {
  searchParams: Promise<{ period?: string; tab?: string }>;
}

export default async function InteligenciaPage({ searchParams }: InteligenciaPageProps) {
  const params = await searchParams;
  const periodKey = params.period || "month";
  const initialTab = params.tab === "operacional" ? "operacional" : "visao_geral";

  const supabase = await createClient();
  const [metrics, operacionalMetrics, operacionalBaseline, baseline] = await Promise.all([
    getInteligenciaMetrics(supabase, DEV_CLINIC_ID, periodKey),
    getDashboardMetrics(supabase, DEV_CLINIC_ID),
    getOperacionalBaseline(supabase, DEV_CLINIC_ID),
    getInteligenciaBaseline(supabase, DEV_CLINIC_ID, periodKey),
  ]);

  return (
    <main className="flex flex-1 flex-col bg-paper">
      <InteligenciaClient
        initialMetrics={metrics}
        operacionalMetrics={operacionalMetrics}
        operacionalBaseline={operacionalBaseline}
        baseline={baseline}
        clinicId={DEV_CLINIC_ID}
        currentPeriodKey={periodKey}
        initialTab={initialTab}
      />
    </main>
  );
}
