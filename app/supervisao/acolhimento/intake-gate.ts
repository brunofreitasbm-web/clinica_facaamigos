import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/database.types";

export type SimpleResult = { success: true } | { success: false; error: string };
export type UrlResult = { success: true; url: string } | { success: false; error: string };

type AdminClient = ReturnType<typeof createAdminClient>;

/** Supervisão (ou gestor): estas actions usam o client admin, que ignora a RLS, então o papel é conferido aqui. */
export async function requireSupervisor(): Promise<{ userId: string } | { error: string }> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { error: staff.error };
  return { userId: staff.userId };
}

type AuditEntry = {
  table: "insurance_intake_batches" | "insurance_intake_leads" | "insurance_intake_lead_files";
  rowId: string;
  action: string;
  actorId: string;
  clinicId: string | null;
  after?: Json;
};

function toAuditRow(e: AuditEntry) {
  return {
    table_name: e.table,
    row_id: e.rowId,
    action: e.action,
    actor_id: e.actorId,
    clinic_id: e.clinicId,
    ...(e.after ? { after: e.after } : {}),
  };
}

/** Grava no audit_log; o erro do insert é ignorado de propósito, como sempre foi nestas actions. */
export async function insertAuditLog(admin: AdminClient, entries: AuditEntry | AuditEntry[]): Promise<void> {
  await admin.from("audit_log").insert(Array.isArray(entries) ? entries.map(toAuditRow) : toAuditRow(entries));
}

/** Paciente criado só por causa de um acolhimento e sem nenhum agendamento volta a "arquivado". */
export async function archivePatientIfNoAppointments(admin: AdminClient, patientId: string): Promise<void> {
  const { count: apptCount } = await admin.from("appointments").select("id", { count: "exact", head: true }).eq("patient_id", patientId);
  if (!apptCount) {
    await admin.from("patients").update({ status: "arquivado" }).eq("id", patientId).eq("entry_source", "acolhimento_plano_saude");
  }
}

export function formatSlotList(slots: { index: number; label: string }[]): string {
  return slots.map((s) => `*${s.index}* - ${s.label}`).join("\n");
}
