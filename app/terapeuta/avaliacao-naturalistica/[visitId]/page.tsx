import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { civilDateInTimeZone, todayInTimeZone } from "@/lib/timezone";
import { requireStaff } from "@/lib/require-staff";
import { openStatuses } from "@/lib/playground/service";
import { fetchAll } from "@/lib/playground/fetch-all";
import { buildSnapshotScores } from "@/lib/playground/snapshot";
import { getProtocolScale } from "@/lib/protocol-assessments";
import { PROTOCOL_LABEL } from "@/lib/protocol-catalog";
import { logRecordAccess } from "@/lib/record-access-log";
import { EvaluationClient } from "./evaluation-client";

export const dynamic = "force-dynamic";

export default async function AvaliacaoNaturalisticaPage({
  params,
  searchParams,
}: {
  params: Promise<{ visitId: string }>;
  searchParams: Promise<{ protocolo?: string }>;
}) {
  const [{ visitId }, { protocolo }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await requireStaff(["terapeuta", "supervisor"])).ok) redirect("/");

  // Leitura sem RLS só daqui para baixo (quem avalia atende crianças sem vínculo com ele).
  const admin = createAdminClient();
  const { data: visit } = await admin
    .from("playground_visits")
    .select(
      "id, scheduled_start, arrived_at, left_at, cancelled_at, playground_series!inner(id, clinic_id, status, protocol_id, patient_id, patients(full_name), playground_locations(name))",
    )
    .eq("id", visitId)
    .maybeSingle();
  const series = Array.isArray(visit?.playground_series) ? visit.playground_series[0] : visit?.playground_series;
  if (!visit || !series || series.clinic_id !== DEV_CLINIC_ID || visit.cancelled_at) notFound();
  const patient = Array.isArray(series.patients) ? series.patients[0] : series.patients;
  const location = Array.isArray(series.playground_locations) ? series.playground_locations[0] : series.playground_locations;
  const concluded = series.status === "concluida";
  const isToday = civilDateInTimeZone(new Date(visit.scheduled_start), CLINIC_TIMEZONE) === todayInTimeZone(CLINIC_TIMEZONE);
  const open = isToday && (await openStatuses(admin)).includes(series.status);

  const [{ data: profile }, { data: protocolRows }, entries] = await Promise.all([
    supabase.from("profiles").select("role, esdm_certified").eq("id", user.id).single(),
    admin.from("protocols").select("id, name, scale, is_generic").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("name"),
    fetchAll((from, to) =>
      admin
        .from("playground_entries")
        .select("kind, protocol_item_id, score, text, author_name_snapshot, saved_at")
        .eq("series_id", series.id)
        .order("saved_at")
        .order("id")
        .range(from, to),
    ),
    logRecordAccess(supabase, series.patient_id, "Avaliação em ambiente naturalístico", user.id),
  ]);

  const canApplyEsdm = profile?.role !== "terapeuta" || profile.esdm_certified === true;
  const protocols = (protocolRows ?? []).filter((p) => p.name !== "esdm" || canApplyEsdm);
  const scores = buildSnapshotScores(
    entries.map((e) => ({
      kind: e.kind as "item" | "evolution",
      protocolItemId: e.protocol_item_id,
      score: e.score,
      savedAt: e.saved_at,
    })),
  );

  // Sem escolha na URL: o único que existe, o que já tem nota ou o da série antiga.
  let selected = protocols.find((p) => p.name === protocolo) ?? (protocols.length === 1 ? protocols[0] : undefined);
  if (!selected) {
    const scoredId = Object.keys(scores)[0];
    const { data: scored } = scoredId
      ? await admin.from("protocol_items").select("protocol_id").eq("id", scoredId).maybeSingle()
      : { data: null };
    selected = protocols.find((p) => p.id === (scored?.protocol_id ?? series.protocol_id));
  }

  // Só os itens do protocolo aberto.
  const { data: itemRows } = selected
    ? await admin
        .from("protocol_items")
        .select("id, domain, level, item_code, description, weight, inverted")
        .eq("protocol_id", selected.id)
        .order("sort_order")
        .order("domain")
        .order("level")
        .order("item_code")
    : { data: [] };

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-5 pb-40 pt-4 sm:px-8 lg:pb-8">
      <header className="flex flex-col gap-1 lg:flex-row lg:items-center lg:gap-4 lg:border-b lg:border-paper-line lg:pb-3">
        <Link href="/terapeuta" className="flex min-h-[44px] w-fit items-center gap-1.5 text-sm font-semibold text-accent no-underline lg:min-h-[36px]">
          <ArrowLeft size={16} aria-hidden /> Início
        </Link>
        <span className="hidden h-5 w-px bg-paper-line-strong lg:inline-block" aria-hidden />
        <div className="flex flex-col gap-0.5 lg:flex-row lg:items-baseline lg:gap-3">
          <h1 className="m-0 text-2xl lg:text-xl">{patient?.full_name ?? "Criança"}</h1>
          <p className="m-0 text-sm text-ink-faint">Avaliação em Ambiente Naturalístico · {location?.name}</p>
        </div>
      </header>

      <EvaluationClient
        visitId={visit.id}
        patientId={series.patient_id}
        open={open}
        concluded={concluded}
        arrived={!!visit.arrived_at}
        left={!!visit.left_at}
        protocolNames={protocols.map((p) => ({ name: p.name, label: PROTOCOL_LABEL[p.name] ?? p.name }))}
        protocol={
          selected
            ? {
                id: selected.id,
                name: selected.name,
                isGeneric: selected.is_generic ?? false,
                scale: getProtocolScale(selected.scale),
                items: (itemRows ?? []).map((i) => ({
                  id: i.id,
                  domain: i.domain,
                  level: i.level,
                  itemCode: i.item_code,
                  description: i.description,
                  weight: i.weight ?? 1,
                  inverted: i.inverted ?? false,
                })),
                assessments: [],
                domainTrends: [],
              }
            : null
        }
        serverScores={scores}
        notes={entries.flatMap((e) => (e.kind === "evolution" && e.text ? [{ text: e.text, author: e.author_name_snapshot }] : []))}
      />
    </main>
  );
}
