import {
  BI_EVADED_PATIENT_STATUSES,
  BI_INACTIVE_PATIENT_STATUSES,
  isInPeriod,
  patientDedupeKey,
  type PatientCheckinIndex,
} from "@/lib/bi-checkin";
import type { Rows } from "./data-fetch";
import type {
  AniversarianteItem,
  EvadedPatientItem,
  EvadedPatientsStat,
  InsurerPatientCountItem,
  InsurerRevenueItem,
  LeadsStat,
  WhatsAppStatItem,
} from "./tipos";

type AllPatients = Rows<"allPatientsWithStatus">;

export function selectPatientBase(allPats: AllPatients, checkinIndex: PatientCheckinIndex) {
  // Base de pacientes pela regra do check-in: só entra quem já foi à recepção.
  // Quem tem cadastro/agendamento/guia sem check-in é lead (ver `leads` abaixo).
  const patientRows = allPats.filter((p) => checkinIndex.checkedInIds.has(p.id));
  const activePatientRows = patientRows.filter(
    (p) => !(BI_INACTIVE_PATIENT_STATUSES as readonly string[]).includes(p.status),
  );
  const activePatientIds = new Set(activePatientRows.map((p) => p.id));
  const activePatientsCount = activePatientRows.length;

  return { patientRows, activePatientIds, activePatientsCount };
}

export function buildWhatsAppStat(
  patientRows: AllPatients,
  checkinIndex: PatientCheckinIndex,
  startISO: string,
  endISO: string,
): WhatsAppStatItem {
  // Cohort real: pacientes NOVOS no período (1º check-in na recepção dentro do
  // período), com origem de entrada via chatbot Twilio (entry_source). Cadastro
  // sem check-in é lead e não entra aqui.
  const WHATSAPP_ENTRY_SOURCES = new Set(["chatbot_whatsapp", "acolhimento_plano_saude"]);
  const isWhatsAppEntry = (entrySource: string | null) =>
    !!entrySource && (WHATSAPP_ENTRY_SOURCES.has(entrySource) || /whats|zap/i.test(entrySource));

  // Cohort do card: pacientes NOVOS no período = 1º check-in dentro do período.
  const newPatientsCohort = patientRows.filter((p) =>
    isInPeriod(checkinIndex.firstCheckinAt.get(p.id), startISO, endISO),
  );
  const totalFirst = newPatientsCohort.length;
  const whatsappCount = newPatientsCohort.filter((p) => isWhatsAppEntry(p.entry_source)).length;
  return {
    totalFirstAppointments: totalFirst,
    whatsappCount,
    whatsappPct: totalFirst > 0 ? Math.round((whatsappCount / totalFirst) * 100) : 0,
  };
}

export function buildPatientsByInsurer(
  insurersList: Rows<"insurersList">,
  patientInsuranceList: Rows<"patientInsuranceList">,
  activePatientIds: Set<string>,
  activePatientsCount: number,
): InsurerPatientCountItem[] {
  const insurerPatientMap = new Map<string, { name: string; count: number }>();
  for (const ins of insurersList ?? []) {
    insurerPatientMap.set(ins.id, { name: ins.name, count: 0 });
  }

  // Só pacientes (com check-in). Cada paciente é contado uma única vez, no
  // primeiro convênio encontrado; quem não tem convênio (ou é marcado como
  // particular) cai em "Particular / sem convênio" com a contagem real — antes
  // havia um piso de 1 e 8 pacientes ficavam fora da soma.
  const PARTICULAR_ID = "particular";
  insurerPatientMap.set(PARTICULAR_ID, { name: "Particular", count: 0 });
  const patientsWithInsurer = new Set<string>();
  for (const pi of patientInsuranceList ?? []) {
    if (!activePatientIds.has(pi.patient_id) || patientsWithInsurer.has(pi.patient_id)) continue;
    if (pi.is_private || !pi.insurer_id) continue;
    const insObj = Array.isArray(pi.insurers) ? pi.insurers[0] : pi.insurers;
    if (!insurerPatientMap.has(pi.insurer_id)) {
      insurerPatientMap.set(pi.insurer_id, { name: insObj?.name || "Plano de Saúde", count: 0 });
    }
    insurerPatientMap.get(pi.insurer_id)!.count++;
    patientsWithInsurer.add(pi.patient_id);
  }
  const privateCount = new Set(
    (patientInsuranceList ?? [])
      .filter((pi) => pi.is_private && activePatientIds.has(pi.patient_id) && !patientsWithInsurer.has(pi.patient_id))
      .map((pi) => pi.patient_id),
  ).size;
  insurerPatientMap.get(PARTICULAR_ID)!.count = privateCount;
  // Quem não tem plano nenhum aparece à parte, para a soma fechar.
  const unknown = activePatientsCount - patientsWithInsurer.size - privateCount;
  if (unknown > 0) insurerPatientMap.set("sem_plano", { name: "Sem plano informado", count: unknown });

  const activeTotalPats = Math.max(1, activePatientsCount);
  return [...insurerPatientMap.entries()]
    .map(([insurerId, item]) => ({
      insurerId,
      insurerName: item.name,
      patientCount: item.count,
      percentage: Math.round((item.count / activeTotalPats) * 100),
    }))
    .sort((a, b) => b.patientCount - a.patientCount);
}

export function buildRevenueByInsurer(items: Rows<"billingItems">): InsurerRevenueItem[] {
  // QUADRO 5: Plano de Saúde por Faturamento — join real via
  // billing_items.billing_period_id -> billing_periods.insurer_id (antes
  // a atribuição era aleatória por item.id.charCodeAt(0) % n).
  const insurerRevMap = new Map<string, { name: string; rev: number }>();

  for (const item of items) {
    const bp = Array.isArray(item.billing_periods) ? item.billing_periods[0] : item.billing_periods;
    if (!bp || item.status === "glosado") continue;
    const insObj = Array.isArray(bp.insurers) ? bp.insurers[0] : bp.insurers;
    const insId = bp.insurer_id;
    const insName = insObj?.name ?? "Plano de Saúde";
    const val = Number(item.amount || 0);

    if (!insurerRevMap.has(insId)) {
      insurerRevMap.set(insId, { name: insName, rev: 0 });
    }
    const curr = insurerRevMap.get(insId)!;
    curr.rev += val;
  }

  const grandTotalRev = Math.max(1, [...insurerRevMap.values()].reduce((sum, i) => sum + i.rev, 0));
  return [...insurerRevMap.entries()]
    .map(([insurerId, item]) => ({
      insurerId,
      insurerName: item.name,
      totalRevenue: item.rev,
      percentage: Math.round((item.rev / grandTotalRev) * 100),
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);}

export function buildEvadedStat(patientRows: AllPatients): EvadedPatientsStat {
  // Só pacientes (com check-in) podem "evadir"; lead que sumiu não é evasão.
  const evadedList: EvadedPatientItem[] = patientRows
    .filter((p) => (BI_EVADED_PATIENT_STATUSES as readonly string[]).includes(p.status))
    .map((p) => ({
      id: p.id,
      name: p.full_name,
      status: p.status || "inativo",
    }));

  const totalEvaded = evadedList.length;
  const totalAllPats = Math.max(1, patientRows.length);
  const evadedRatePct = Math.round((totalEvaded / totalAllPats) * 100);
  return {
    totalEvaded,
    evadedRatePct,
    list: evadedList.slice(0, 10),
  };}

export function buildBirthdays(
  patientsList: Rows<"patientsList">,
  checkinIndex: PatientCheckinIndex,
  startISO: string,
): AniversarianteItem[] {
  const currentStart = new Date(startISO);
  const targetMonth = currentStart.getMonth() + 1;
  const aniversariantes: AniversarianteItem[] = [];

  // Só pacientes (com check-in) e sem cadastro duplicado (mesmo nome + nascimento):
  // o botão "Enviar Parabéns" dispara WhatsApp, então lead não pode aparecer aqui.
  const seenBirthdayKeys = new Set<string>();
  for (const pat of patientsList ?? []) {
    if (!pat.birth_date) continue;
    if (!checkinIndex.checkedInIds.has(pat.id)) continue;
    const dedupeKey = patientDedupeKey(pat.full_name, pat.birth_date);
    if (seenBirthdayKeys.has(dedupeKey)) continue;
    seenBirthdayKeys.add(dedupeKey);
    const bdate = new Date(pat.birth_date);
    const bMonth = bdate.getUTCMonth() + 1;
    const bDay = bdate.getUTCDate();

    if (bMonth === targetMonth) {
      const todayYear = new Date().getFullYear();
      const age = todayYear - bdate.getUTCFullYear();
      aniversariantes.push({
        id: pat.id,
        name: pat.full_name,
        type: "paciente",
        birthDay: bDay,
        birthMonth: bMonth,
        formattedDate: `${String(bDay).padStart(2, "0")}/${String(bMonth).padStart(2, "0")}`,
        age: age > 0 && age < 120 ? age : undefined,
      });
    }
  }

  aniversariantes.sort((a, b) => a.birthDay - b.birthDay);

  return aniversariantes;
}

export function buildLeads(
  allPats: AllPatients,
  checkinIndex: PatientCheckinIndex,
  startISO: string,
  endISO: string,
  prevStartISO: string,
  prevEndISO: string,
): LeadsStat {
  const leadRows = allPats.filter(
    (p) =>
      !checkinIndex.checkedInIds.has(p.id) &&
      !(BI_INACTIVE_PATIENT_STATUSES as readonly string[]).includes(p.status),
  );
  return {
    total: leadRows.length,
    scheduledNoCheckin: leadRows.filter((p) => checkinIndex.scheduledIds.has(p.id)).length,
    noSchedule: leadRows.filter((p) => !checkinIndex.scheduledIds.has(p.id)).length,
    newInPeriod: allPats.filter((p) => isInPeriod(p.created_at, startISO, endISO)).length,
    newInPrevPeriod: allPats.filter((p) => isInPeriod(p.created_at, prevStartISO, prevEndISO)).length,
  };
}
