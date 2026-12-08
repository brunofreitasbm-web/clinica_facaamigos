/**
 * Lê no banco tudo o que o relatório precisa e já faz as contas. Usa o cliente
 * do usuário (RLS): só supervisão e gestor chegam aqui, da própria clínica.
 */
import type { Supa } from "@/lib/supa";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { getClinicIdentity } from "@/lib/clinic-identity";
import { getPlaygroundDetail, type PlaygroundDetailSeries } from "./detail";
import { protocolBlocks } from "./report-other-pure";
import { OTHER_PROTOCOLS } from "./report-other-texts";
import { PROTOCOL_LABEL } from "@/lib/protocol-catalog";
import { compareMilestones, domainResults, type Milestone } from "./report-pure";
import { describeSessions, formatCrp, normalizeDomain, replacePlaygroundMention, reportSufficiency, toMilestone } from "./report-draft-pure";

const fmtDate = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit", year: "numeric" });
const fmtMonth = new Intl.DateTimeFormat("pt-BR", { timeZone: CLINIC_TIMEZONE, month: "long", year: "numeric" });
const date = (iso: string) => fmtDate.format(new Date(iso));

const vbmappDomains = (s: PlaygroundDetailSeries) =>
  s.domains.filter((d) => d.protocol === "vbmapp").map((d) => ({ ...d, domain: d.area }));

const milestonesOf = (s: PlaygroundDetailSeries): Milestone[] =>
  vbmappDomains(s).flatMap((d) => d.items.flatMap((i) => toMilestone(d.domain, i.code, i.score) ?? []));

const NOT_FOUND = "Avaliação não encontrada. Atualize a página.";

export async function loadReportData(supabase: Supa, seriesId: string) {
  const { data: series } = await supabase
    .from("playground_series")
    .select("patient_id, clinic_id")
    .eq("id", seriesId)
    .maybeSingle();
  if (!series) return { ok: false as const, error: NOT_FOUND };

  const [detail, { data: patient }, { data: guardians }, clinic, { data: signer }, { data: anamnesis }] =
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
    ]);

  // `detail` vem da mais nova para a mais antiga: a anterior é a próxima com dados.
  const index = detail.findIndex((s) => s.id === seriesId);
  const current = detail[index];
  if (!current || !patient) return { ok: false as const, error: NOT_FOUND };
  if (!signer?.responsavel_tecnico || !signer.responsavel_tecnico_conselho) {
    return { ok: false as const, error: "Falta a responsável técnica e o CRP no cadastro da clínica. Preencha e tente de novo." };
  }

  const milestones = milestonesOf(current);
  const others = protocolBlocks(
    current.domains,
    detail.slice(index + 1).map((s) => s.domains),
  );
  const included = current.domains.filter((d) => d.protocol === "vbmapp" || d.protocol in OTHER_PROTOCOLS);
  const omitted = [...new Set(current.domains.filter((d) => !included.includes(d)).map((d) => PROTOCOL_LABEL[d.protocol] ?? d.protocol))];
  if (included.length === 0 && omitted.length > 0) {
    return { ok: false as const, error: `Ainda não há texto de relatório para ${omitted.join(", ")}. Peça à supervisão o texto do protocolo.` };
  }
  const visits = current.visits.filter((v) => v.entryCount > 0);
  const insufficient = reportSufficiency(
    visits.length,
    included.reduce((a, d) => a + d.items.length, 0),
  );
  if (insufficient) return { ok: false as const, error: insufficient };

  const previousSeries = milestones.length ? detail.slice(index + 1).find((s) => milestonesOf(s).length > 0) : undefined;
  const previousVisit = previousSeries?.visits.find((v) => v.entryCount > 0);
  const previous = previousSeries && {
    label: previousVisit ? `Avaliação anterior (${fmtMonth.format(new Date(previousVisit.scheduledStart))})` : "Avaliação anterior",
    results: domainResults(milestonesOf(previousSeries)),
    change: compareMilestones(milestonesOf(previousSeries), milestones),
  };

  const place =
    current.locationName.replace(/(faça ?amigos|play ?ground|inclusivo)/gi, "").replace(/^[\s—·-]+|[\s—·-]+$/g, "") ||
    current.locationName;

  const sessions = describeSessions(
    visits.map((v) => v.scheduledStart),
    place,
  );

  const people = new Map<string, string>();
  for (const e of [...included.flatMap((d) => d.items), ...current.evolutions]) {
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
    // Domínio de outro protocolo leva a mesma chave do resultado ("esdm|Brincar").
    domains: included.map((d) => ({
      key: d.protocol === "vbmapp" ? normalizeDomain(d.area) : `${d.protocol}|${d.area.replace(/^[A-Z]\. /, "")}`,
      items: d.items,
    })),
    results: milestones.length ? domainResults(milestones) : [],
    others,
    omitted,
    previous,
    sessionsCount: visits.length,
    period: `${date(visits[0].scheduledStart)} a ${date(visits[visits.length - 1].scheduledStart)}`,
    place,
    sessions,
    team: [...people.values()].join("; "),
    observations: current.evolutions.map((e) => ({
      text: replacePlaygroundMention(e.text),
      byline: `${e.visitNo ? `Visita ${e.visitNo} · ` : ""}Avaliador(a): ${e.authorName} · Registrado em: ${date(e.savedAt)}`,
    })),
  };
}
