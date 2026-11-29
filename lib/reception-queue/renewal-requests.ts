import type { Supa } from "@/lib/supa";

/** Guia nova já pedida ao plano, aguardando a resposta (linha "pendente" de `authorizations`). */
export type RenewalPendingGuide = {
  authorizationId: string;
  requestedAt: string | null;
  sessionsRequested: number;
  validFrom: string;
  validTo: string;
};

export type AuthorizationRenewalRequest = {
  id: string;
  patientId: string;
  patientName: string;
  insurerName: string;
  status: "pendente" | "solicitada_convenio";
  createdAt: string;
  pendingGuide?: RenewalPendingGuide;
};

/**
 * Solicitações de renovação já abertas automaticamente (tabela
 * `authorization_renewal_requests`, ver supabase/migrations/20260906000017_
 * authorization_renewal_requests.sql) pela rotina diária
 * `refresh_authorization_renewal_requests` — a mesma condição de vencimento
 * ≤15 dias / ≤4 sessões restantes que `getExpiringAuthorizations` já mostra
 * como aviso, só que aqui a solicitação (e o aviso à família) já foi
 * disparada; falta só a recepção cadastrar a nova guia na AutorizacaoWizard
 * e marcar como resolvida (ver authorization-renewal-actions.ts nesta pasta).
 */
export async function getAuthorizationRenewalRequests(supabase: Supa, clinicId: string): Promise<AuthorizationRenewalRequest[]> {
  const { data } = await supabase
    .from("authorization_renewal_requests")
    .select(
      "id, status, created_at, authorization_id, patient_insurance:patient_insurance_id(patient_id, insurers(name), patients(id, full_name, clinic_id))",
    )
    .in("status", ["pendente", "solicitada_convenio"])
    .order("created_at", { ascending: true });

  // Guia nova já pedida ao plano: linha "pendente" apontando para a guia atual.
  const previousIds = (data ?? []).map((r) => r.authorization_id).filter((id): id is string => Boolean(id));
  const pendingByPrevious = new Map<string, RenewalPendingGuide>();
  if (previousIds.length > 0) {
    const { data: pending } = await supabase
      .from("authorizations")
      .select("id, previous_authorization_id, requested_at, sessions_authorized, valid_from, valid_to")
      .eq("status", "pendente")
      .in("previous_authorization_id", previousIds);
    for (const a of pending ?? []) {
      if (!a.previous_authorization_id) continue;
      pendingByPrevious.set(a.previous_authorization_id, {
        authorizationId: a.id,
        requestedAt: a.requested_at,
        sessionsRequested: a.sessions_authorized,
        validFrom: a.valid_from,
        validTo: a.valid_to,
      });
    }
  }

  const result: AuthorizationRenewalRequest[] = [];
  for (const r of data ?? []) {
    const pi = Array.isArray(r.patient_insurance) ? r.patient_insurance[0] : r.patient_insurance;
    if (!pi) continue;
    const patient = Array.isArray(pi.patients) ? pi.patients[0] : pi.patients;
    if (!patient || patient.clinic_id !== clinicId) continue;
    const insurerName = (Array.isArray(pi.insurers) ? pi.insurers[0]?.name : pi.insurers?.name) ?? "Plano de Saúde";

    result.push({
      id: r.id,
      patientId: patient.id,
      patientName: patient.full_name,
      insurerName,
      status: r.status as "pendente" | "solicitada_convenio",
      createdAt: r.created_at,
      pendingGuide: r.authorization_id ? pendingByPrevious.get(r.authorization_id) : undefined,
    });
  }
  return result;
}
