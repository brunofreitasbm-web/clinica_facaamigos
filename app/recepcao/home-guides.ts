import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { groupExpiringGuides, type ActiveGuide } from "@/lib/expiring-guides-pure";
import { buildRenewalRequestMessage, buildWhatsappLink } from "@/lib/whatsapp-message";
import { computeAbaBalance, type AbaBalance } from "@/lib/aba-training";
import type { ExpiringGuideRow } from "./expiring-guides-card";
import type { GuideSummary } from "./nova-sessao-dialog";
import type { SupabaseServer } from "./home-catalog";

type AbaAuth = { procedureCode: string; sessionsAuthorized: number; sessionsUsed: number; validFrom: string; validTo: string };

// ── Guias vencendo · 7 dias + mapa paciente→guia ativa (preview no diálogo
// "Nova sessão") — duas leituras da mesma autorização ativa, sem 2º nível
// de filtro embutido no Postgrest (evitamos `patient_insurance.patients.…`,
// que não é garantido; seguimos o padrão de lib/patient-stage.ts: filtra
// clinic_id na tabela-base e junta o resto em JS).
async function loadActiveGuides(supabase: SupabaseServer, patients: { id: string; full_name: string }[] | null) {
  const patientIds = (patients ?? []).map((p) => p.id);
  const { data: patientInsurances } = patientIds.length
    ? await supabase
        .from("patient_insurance")
        .select("id, patient_id, insurers(name)")
        .in("patient_id", patientIds)
    : { data: [] as { id: string; patient_id: string; insurers: { name: string } | { name: string }[] | null }[] };

  const insuranceIds = (patientInsurances ?? []).map((pi) => pi.id);
  const { data: activeAuths } = insuranceIds.length
    ? await supabase
        .from("authorizations")
        .select(
          "id, patient_insurance_id, guide_number, sessions_used, sessions_authorized, valid_from, valid_to, procedure_code",
        )
        .in("patient_insurance_id", insuranceIds)
        .eq("status", "ativa")
    : { data: [] as { id: string; patient_insurance_id: string; guide_number: string | null; sessions_used: number; sessions_authorized: number; valid_from: string; valid_to: string; procedure_code: string }[] };

  const insuranceById = new Map((patientInsurances ?? []).map((pi) => [pi.id, pi]));
  const patientNameById = new Map((patients ?? []).map((p) => [p.id, p.full_name]));

  const guidesByPatient: Record<string, GuideSummary> = {};
  // Saldo do bolso ABA por paciente: mesma soma da função SQL
  // `aba_training_balance`, feita aqui em JS pra não disparar um RPC por
  // paciente na home. O número que decide o fechamento continua sendo o do
  // banco (`aba_training_consume_pool`).
  const abaAuthsByPatient = new Map<string, AbaAuth[]>();
  const activeGuides: ActiveGuide[] = [];

  for (const auth of activeAuths ?? []) {
    const insurance = insuranceById.get(auth.patient_insurance_id);
    if (!insurance) continue;
    const insurerName =
      (Array.isArray(insurance.insurers) ? insurance.insurers[0]?.name : insurance.insurers?.name) ?? "Plano de Saúde";
    const summary: GuideSummary = {
      insurerName,
      guideNumber: auth.guide_number,
      sessionsUsed: auth.sessions_used,
      sessionsAuthorized: auth.sessions_authorized,
      validTo: auth.valid_to,
    };
    guidesByPatient[insurance.patient_id] = summary;

    const abaList = abaAuthsByPatient.get(insurance.patient_id) ?? [];
    abaList.push({
      procedureCode: auth.procedure_code,
      sessionsAuthorized: auth.sessions_authorized,
      sessionsUsed: auth.sessions_used,
      validFrom: auth.valid_from,
      validTo: auth.valid_to,
    });
    abaAuthsByPatient.set(insurance.patient_id, abaList);

    activeGuides.push({
      id: auth.id,
      patientId: insurance.patient_id,
      patientName: patientNameById.get(insurance.patient_id) ?? "—",
      insurerName,
      procedureCode: auth.procedure_code,
      guideNumber: auth.guide_number,
      sessionsUsed: auth.sessions_used,
      sessionsAuthorized: auth.sessions_authorized,
      validTo: auth.valid_to,
    });
  }

  return { guidesByPatient, abaAuthsByPatient, activeGuides };
}

// Uma linha por paciente (regra em lib/expiring-guides-pure.ts) + link de
// WhatsApp "Renovar guia" para o responsável (financeiro primeiro).
async function loadExpiringRows(
  supabase: SupabaseServer,
  activeGuides: ActiveGuide[],
  today: string,
  fifteenDaysStr: string,
  now: Date,
): Promise<ExpiringGuideRow[]> {
  const expiringGroups = groupExpiringGuides(activeGuides, today, fifteenDaysStr);
  const expiringPatientIds = expiringGroups.map((g) => g.patientId);
  const [{ data: expiringGuardians }, { data: renewalContacts }] = await Promise.all([
    expiringPatientIds.length
      ? supabase
          .from("guardians")
          .select("patient_id, full_name, phone, is_financial")
          .in("patient_id", expiringPatientIds)
      : { data: [] as { patient_id: string; full_name: string; phone: string | null; is_financial: boolean }[] },
    // Último "Renovar guia" por paciente (só os dos últimos 30 dias: um contato antigo
    // não deve mascarar um alerta novo).
    expiringPatientIds.length
      ? supabase
          .from("guide_renewal_contacts")
          .select("patient_id, contacted_at")
          .in("patient_id", expiringPatientIds)
          .gte("contacted_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
          .order("contacted_at", { ascending: false })
      : { data: [] as { patient_id: string; contacted_at: string }[] },
  ]);
  const lastContactByPatient = new Map<string, string>();
  for (const c of renewalContacts ?? []) if (!lastContactByPatient.has(c.patient_id)) lastContactByPatient.set(c.patient_id, c.contacted_at);
  return expiringGroups.map((group) => {
    const list = (expiringGuardians ?? []).filter((g) => g.patient_id === group.patientId && g.phone);
    const guardian = pickFinancialOrFirst(list);
    const first = group.guides.find((g) => g.validTo === group.nextValidTo) ?? group.guides[0];
    const message = buildRenewalRequestMessage({
      guardianName: guardian?.full_name,
      patientName: group.patientName,
      insurerName: group.insurerName,
      reason: group.reason,
      validTo: group.reason === "vencendo" ? first.validTo : null,
      sessionsRemaining: group.lowestBalance,
    });
    return {
      ...group,
      renewUrl: guardian?.phone ? buildWhatsappLink(guardian.phone, message) : null,
      lastContactedAt: lastContactByPatient.get(group.patientId) ?? null,
    };
  });
}

type AbaSettings = { poolProcedureCodes: string[]; sessionsPerBlock: number };

function buildAbaBalances(abaAuthsByPatient: Map<string, AbaAuth[]>, aba: AbaSettings, day: string) {
  const abaBalanceByPatient: Record<string, AbaBalance> = {};
  for (const [patientId, auths] of abaAuthsByPatient) {
    const balance = computeAbaBalance(auths, aba.poolProcedureCodes, aba.sessionsPerBlock, day);
    if (balance.sessionsRemaining > 0) abaBalanceByPatient[patientId] = balance;
  }
  return abaBalanceByPatient;
}

export async function loadHomeGuides(
  supabase: SupabaseServer,
  patients: { id: string; full_name: string }[] | null,
  dates: { day: string; today: string; fifteenDaysStr: string; now: Date },
  aba: AbaSettings,
) {
  const { guidesByPatient, abaAuthsByPatient, activeGuides } = await loadActiveGuides(supabase, patients);
  const expiringRows = await loadExpiringRows(supabase, activeGuides, dates.today, dates.fifteenDaysStr, dates.now);
  const abaBalanceByPatient = buildAbaBalances(abaAuthsByPatient, aba, dates.day);
  return { guidesByPatient, expiringRows, abaBalanceByPatient };
}
