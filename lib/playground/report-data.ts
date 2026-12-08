/**
 * Lê no banco tudo o que o relatório precisa e já faz as contas. Usa o cliente
 * do usuário (RLS): só supervisão e gestor chegam aqui, da própria clínica.
 */
import type { Supa } from "@/lib/supa";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { getPlaygroundDetail, type PlaygroundDetailSeries } from "./detail";
import { compareMilestones, domainResults, type Milestone } from "./report-pure";
import { formatCrp, replacePlaygroundMention, reportSufficiency, toMilestone } from "./report-draft-pure";

const fmtDate = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit", year: "numeric" });
const fmtMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, month: "long", year: "numeric" });
const date = (iso: string) => fmtDate.format(new Date(iso));

const milestonesOf = (s: PlaygroundDetailSeries): Milestone[] =>
  s.domains.flatMap((d) => d.items.flatMap((i) => toMilestone(d.domain, i.code, i.score) ?? []));

function duration(minutes: number) {
  if (minutes % 60 !== 0) return `${minutes} minutos`;
  return minutes === 60 ? "1 hora" : `${minutes / 60} horas`;
}

const NOT_FOUND = "Avaliação não encontrada. Atualize a página.";

export async function loadReportData(supabase: Supa, seriesId: string) {
  const { data: series } = await supabase
    .from("playground_series")
    .select("patient_id, clinic_id, protocol_id, protocols(name)")
    .eq("id", seriesId)
    .maybeSingle();
  if (!series) return { ok: false as const, error: NOT_FOUND };
  const protocol = Array.isArray(series.protocols) ? series.protocols[0] : series.protocols;
  if (protocol?.name !== "vbmapp") {
    return { ok: false as const, error: "O relatório em PDF está disponível só para avaliações VB-MAPP." };
  }

  const [detail, { data: patient }, { data: guardians }, clinic, { data: signer }, { data: anamnesis }, { data: sameProtocol }, { data: durations }] =
    await Promise.all([
      getPlaygroundDetail(supabase, series.patient_id),
      supabase.from("patients").select("full_name, birth_date").eq("id", series.patient_id).maybeSingle(),
      supabase.from("guardians").select("full_name").eq("patient_id", series.patient_id).order("is_financial", { ascending: false }),
      getClinicIdentity(supabase, series.clinic_id),
      supabase.from("clinics").select("responsavel_tecnico, responsavel_tecnico_conselho").eq("id", series.clinic_id).maybeSingle(),
      supabase
        .from("anamneses")
        .select("structured, free_text")
        .eq("patient_id", series.patient_id)
        .order("conducted_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("playground_series").select("id").eq("patient_id", series.patient_id).eq("protocol_id", series.protocol_id),
      supabase.from("playground_visits").select("visit_no, duration_min").eq("series_id", seriesId),
    ]);

  // `detail` vem da mais nova para a mais antiga: a anterior é a próxima com dados.
  const index = detail.findIndex((s) => s.id === seriesId);
  const current = detail[index];
  if (!current || !patient) return { ok: false as const, error: NOT_FOUND };
  if (!signer?.responsavel_tecnico || !signer.responsavel_tecnico_conselho) {
    return { ok: false as const, error: "Falta a responsável técnica e o CRP no cadastro da clínica. Preencha e tente de novo." };
  }

  const milestones = milestonesOf(current);
  const visits = current.visits.filter((v) => v.entryCount > 0);
  const insufficient = reportSufficiency(visits.length, milestones.length);
  if (insufficient) return { ok: false as const, error: insufficient };

  const previousSeries = detail
    .slice(index + 1)
    .find((s) => (sameProtocol ?? []).some((x) => x.id === s.id) && milestonesOf(s).length > 0);
  const previousVisit = previousSeries?.visits.find((v) => v.entryCount > 0);
  const previous = previousSeries && {
    label: previousVisit ? `Avaliação anterior (${fmtMonth.format(new Date(previousVisit.scheduledStart))})` : "Avaliação anterior",
    results: domainResults(milestonesOf(previousSeries)),
    change: compareMilestones(milestonesOf(previousSeries), milestones),
  };

  const minutes = (durations ?? []).filter((d) => visits.some((v) => v.visitNo === d.visit_no)).map((d) => d.duration_min);
  const count = (value: number) => minutes.filter((m) => m === value).length;
  const usual = [...minutes].sort((a, b) => count(b) - count(a))[0] ?? 60;
  const place =
    current.locationName.replace(/(faça ?amigos|play ?ground|inclusivo)/gi, "").replace(/^[\s—·-]+|[\s—·-]+$/g, "") ||
    current.locationName;

  const people = new Map<string, string>();
  for (const e of [...current.domains.flatMap((d) => d.items), ...current.evolutions]) {
    people.set(e.authorName, e.authorSpecialty ? `${e.authorName} (${e.authorSpecialty})` : e.authorName);
  }

  return {
    ok: true as const,
    patientId: series.patient_id,
    patientName: patient.full_name,
    birthDate: patient.birth_date ? date(`${patient.birth_date}T12:00:00`) : "não informada",
    guardianNames: (guardians ?? []).map((g) => g.full_name),
    clinic,
    signerName: signer.responsavel_tecnico,
    signerCrp: formatCrp(signer.responsavel_tecnico_conselho),
    anamnesis,
    domains: current.domains,
    results: domainResults(milestones),
    previous,
    sessionsCount: visits.length,
    period: `${date(visits[0].scheduledStart)} a ${date(visits[visits.length - 1].scheduledStart)}`,
    place,
    encounters: `${visits.length} encontro${visits.length === 1 ? "" : "s"} de ${duration(usual)}`,
    team: [...people.values()].join("; "),
    observations: current.evolutions.map((e) => ({
      text: replacePlaygroundMention(e.text),
      byline: `${e.visitNo ? `Visita ${e.visitNo} · ` : ""}Avaliador(a): ${e.authorName} · Registrado em: ${date(e.savedAt)}`,
    })),
  };
}
