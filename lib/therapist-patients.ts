import type { Supa } from "@/lib/supa";

export type TherapistPatientItem = {
  id: string;
  full_name: string;
  status: string;
  birth_date: string | null;
  sexo: string | null;
  insurer_name: string;
};

type RawPatient = {
  id: string;
  full_name: string;
  status: string;
  birth_date?: string | null;
  sexo?: string | null;
  patient_insurance?:
    | { is_private?: boolean | null; insurers?: { name?: string | null } | { name?: string | null }[] | null }
    | { is_private?: boolean | null; insurers?: { name?: string | null } | { name?: string | null }[] | null }[]
    | null;
};

function resolveInsurerName(raw: RawPatient["patient_insurance"]): string {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  if (list.length === 0) return "Particular";
  const first = list[0];
  if (first.is_private) return "Particular";
  const ins = Array.isArray(first.insurers) ? first.insurers[0] : first.insurers;
  return ins?.name?.trim() || "Plano de Saúde";
}

function toItem(p: RawPatient): TherapistPatientItem {
  return {
    id: p.id,
    full_name: p.full_name,
    status: p.status,
    birth_date: p.birth_date ?? null,
    sexo: p.sexo ?? null,
    insurer_name: resolveInsurerName(p.patient_insurance),
  };
}

const PATIENT_SELECT = "id, full_name, status, birth_date, sexo, patient_insurance(is_private, insurers(name))";

/**
 * Retorna todos os pacientes que o terapeuta tem permissão de acessar no Prontuário Unificado.
 *
 * Um terapeuta possui acesso ao prontuário se:
 * 1. Possui vínculo em `patient_access` (access_type = 'terapeuta' e revoked_at nulo);
 * 2. Está escalado ou possui qualquer agendamento em `appointments` (`therapist_id = therapistId`);
 * 3. Já realizou ou registrou qualquer evolução em `session_notes` (`therapist_id` ou `author_id`).
 */
export async function getTherapistPatients(
  supabase: Supa,
  therapistId: string,
): Promise<TherapistPatientItem[]> {
  const [accessRes, apptsRes, notesRes] = await Promise.all([
    supabase
      .from("patient_access")
      .select(`patient_id, patients(${PATIENT_SELECT})`)
      .eq("profile_id", therapistId)
      .eq("access_type", "terapeuta")
      .is("revoked_at", null),

    supabase
      .from("appointments")
      .select(`patient_id, patients(${PATIENT_SELECT})`)
      .eq("therapist_id", therapistId),

    supabase
      .from("session_notes")
      .select(`appointments!inner(patient_id, patients(${PATIENT_SELECT}))`)
      .or(`therapist_id.eq.${therapistId},author_id.eq.${therapistId}`),
  ]);

  const patientMap = new Map<string, TherapistPatientItem>();

  if (accessRes.data) {
    for (const item of accessRes.data) {
      const p = (Array.isArray(item.patients) ? item.patients[0] : item.patients) as RawPatient | null;
      if (p && p.id) {
        patientMap.set(p.id, toItem(p));
      }
    }
  }

  if (apptsRes.data) {
    for (const item of apptsRes.data) {
      const p = (Array.isArray(item.patients) ? item.patients[0] : item.patients) as RawPatient | null;
      if (p && p.id) {
        patientMap.set(p.id, toItem(p));
      }
    }
  }

  if (notesRes.data) {
    for (const item of notesRes.data) {
      const appt = Array.isArray(item.appointments) ? item.appointments[0] : item.appointments;
      if (appt) {
        const p = (Array.isArray(appt.patients) ? appt.patients[0] : appt.patients) as RawPatient | null;
        if (p && p.id) {
          patientMap.set(p.id, toItem(p));
        }
      }
    }
  }

  return Array.from(patientMap.values()).sort((a, b) =>
    a.full_name.localeCompare(b.full_name),
  );
}
