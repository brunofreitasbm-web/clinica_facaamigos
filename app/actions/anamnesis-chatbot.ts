"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/lib/require-staff";

export interface AnamnesisRequestItem {
  id: string;
  guardian_name: string;
  guardian_phone: string;
  guardian_cpf: string;
  child_name: string;
  laudo_pdf_url?: string | null;
  guia_pdf_url?: string | null;
  carteirinha_frente_url?: string | null;
  carteirinha_verso_url?: string | null;
  card_number?: string | null;
  is_private?: boolean;
  status: "pendente_supervisor" | "aprovado" | "rejeitado" | "agendado" | "cancelado";
  rejection_reason?: string | null;
  created_at: string;
  selected_slot_starts_at?: string | null;
}

export async function getPendingAnamnesisRequestsAction(): Promise<{
  success: boolean;
  requests?: AnamnesisRequestItem[];
  error?: string;
}> {
  try {
    const staff = await requireStaff();
    if (!staff.ok) return { success: false, error: staff.error };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const supabase = createAdminClient() as any;

    const { data, error } = await supabase
      .from("anamnesis_scheduling_requests")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      requests: (data as AnamnesisRequestItem[]) || [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
