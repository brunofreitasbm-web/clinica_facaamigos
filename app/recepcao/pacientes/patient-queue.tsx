import type { ReactNode } from "react";
import type { createClient } from "@/lib/supabase/server";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getReceptionQueue, isPendingQueueItem } from "@/lib/reception-queue";
import {
  PANEL_CATEGORIES,
  pillForQueueCategory,
  pillsFromLeadPendencies,
  type PatientPill,
} from "@/lib/patient-pills-pure";
import { buildWorkspaceItems } from "./pendencias/queue-items";

export type PatientPanel = { id: string; label: string; node: ReactNode };

/**
 * Pendências da fila da recepção deste paciente: pílulas e painéis de ação
 * (resolver falta, renovar guia, pedir documento...). Mesma regra da lista de
 * Pacientes, só que para um paciente.
 */
export async function loadPatientQueue(
  supabase: Awaited<ReturnType<typeof createClient>>,
  patientId: string,
  userId: string | null,
): Promise<{ queuePills: PatientPill[]; leadPills: PatientPill[]; panels: PatientPanel[] }> {
  const [fullQueue, { data: reassignCandidates }] = await Promise.all([
    getReceptionQueue(supabase),
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("active", true)
      .in("role", ["recepcao", "supervisor", "gestor"])
      .order("full_name", { ascending: true }),
  ]);
  const queue = fullQueue.filter(isPendingQueueItem).filter((item) => item.patientId === patientId);
  const workspaceItems = buildWorkspaceItems(queue, { reassignCandidates, userId, patientMode: true });

  const queuePills: PatientPill[] = [];
  const leadPills: PatientPill[] = [];
  const panels: PatientPanel[] = [];
  queue.forEach((item, index) => {
    const pill = pillForQueueCategory(item.category);
    if (pill) queuePills.push(pill);
    if (item.category === "cadastro_assistido_ia" && item.draft) {
      leadPills.push(...pillsFromLeadPendencies(item.draft.pendencies.pills));
    }
    if (PANEL_CATEGORIES.includes(item.category)) {
      panels.push({ id: item.id, label: item.categoryLabel, node: workspaceItems[index].detail });
    }
  });
  return { queuePills, leadPills, panels };
}
