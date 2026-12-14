import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Supa } from "@/lib/supa";
import { CompleteEvaluationsButton } from "./complete-evaluations-button";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = SupabaseClient<any>;

type EvalRow = {
  patient_id: string;
  starts_at: string;
  patients: { full_name: string; evaluations_completed_at: string | null } | { full_name: string; evaluations_completed_at: string | null }[] | null;
};

type PlaygroundRow = {
  patient_id: string;
  concluded_at: string | null;
  created_at: string;
  patients: { full_name: string; evaluations_completed_at: string | null } | { full_name: string; evaluations_completed_at: string | null }[] | null;
};

type PatientItem = {
  patientId: string;
  patientName: string;
  lastDate: string;
  sourceLabel: string;
  completedAt: string | null;
  statusLabel: string | null;
};

function unwrapPatient<T>(p: T | T[] | null): T | null {
  return Array.isArray(p) ? (p[0] ?? null) : p;
}

/**
 * Home do Avaliador: pacientes avaliados (na clínica ou ambiente naturalístico).
 * Traz no topo quem ainda aguarda o OK do avaliador para disparar o WhatsApp de
 * agendamento da devolutiva (1 clique).
 */
export async function MeusAvaliadosSection({ supabase, therapistId }: { supabase: Supa; therapistId: string }) {
  const admin = createAdminClient() as unknown as Loose;

  const [evalRes, playgroundRes] = await Promise.all([
    admin
      .from("appointments")
      .select("patient_id, starts_at, patients(full_name, evaluations_completed_at)")
      .eq("therapist_id", therapistId)
      .eq("is_evaluation", true)
      .eq("status", "realizada")
      .order("starts_at", { ascending: false })
      .limit(150),
    admin
      .from("playground_series")
      .select("patient_id, concluded_at, created_at, patients(full_name, evaluations_completed_at)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .in("status", ["liberada", "em_andamento", "concluida"])
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const byPatient = new Map<string, { name: string; date: string; source: string; completedAt: string | null }>();

  for (const r of (evalRes.data ?? []) as unknown as EvalRow[]) {
    const p = unwrapPatient(r.patients);
    if (!byPatient.has(r.patient_id)) {
      byPatient.set(r.patient_id, {
        name: p?.full_name ?? "Paciente",
        date: r.starts_at,
        source: "Clínica",
        completedAt: p?.evaluations_completed_at ?? null,
      });
    }
  }

  for (const s of (playgroundRes.data ?? []) as unknown as PlaygroundRow[]) {
    const p = unwrapPatient(s.patients);
    const existing = byPatient.get(s.patient_id);
    if (!existing) {
      byPatient.set(s.patient_id, {
        name: p?.full_name ?? "Paciente",
        date: s.concluded_at ?? s.created_at,
        source: "Naturalístico",
        completedAt: p?.evaluations_completed_at ?? null,
      });
    } else if (existing.source === "Clínica") {
      existing.source = "Clínica + Naturalístico";
    }
  }

  const patientIds = Array.from(byPatient.keys());
  if (patientIds.length === 0) return null;

  const [offersRes, feedbackRes] = await Promise.all([
    admin
      .from("evaluation_offers")
      .select("patient_id, status")
      .eq("offer_kind", "devolutiva")
      .in("patient_id", patientIds)
      .order("created_at", { ascending: false }),
    admin
      .from("appointments")
      .select("patient_id, status")
      .eq("is_patient_feedback", true)
      .in("patient_id", patientIds)
      .in("status", ["agendada", "confirmada", "realizada"]),
  ]);

  const offerStatusByPatient = new Map<string, string>();
  for (const o of (offersRes.data ?? []) as { patient_id: string; status: string }[]) {
    if (!offerStatusByPatient.has(o.patient_id)) offerStatusByPatient.set(o.patient_id, o.status);
  }
  const hasFeedbackAppointment = new Set<string>(
    ((feedbackRes.data ?? []) as { patient_id: string }[]).map((a) => a.patient_id),
  );

  const items: PatientItem[] = patientIds.map((patientId) => {
    const info = byPatient.get(patientId)!;
    const offerStatus = offerStatusByPatient.get(patientId);
    let statusLabel: string | null = null;
    if (hasFeedbackAppointment.has(patientId)) statusLabel = "Devolutiva agendada";
    else if (offerStatus === "aguardando_supervisor") statusLabel = "Aguardando confirmação";
    else if (offerStatus === "aguardando_interesse" || offerStatus === "aguardando_escolha") statusLabel = "WhatsApp enviado";
    else if (info.completedAt) statusLabel = "Avaliações concluídas";

    return {
      patientId,
      patientName: info.name,
      lastDate: info.date,
      sourceLabel: info.source,
      completedAt: info.completedAt,
      statusLabel,
    };
  });

  const pendingOk = items.filter((i) => !i.completedAt && !hasFeedbackAppointment.has(i.patientId));
  const completed = items.filter((i) => i.completedAt || hasFeedbackAppointment.has(i.patientId));
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit" });

  return (
    <div className="flex flex-col gap-5">
      {pendingOk.length > 0 && (
        <section aria-labelledby="avaliacoes-aguardando-ok">
          <h6 id="avaliacoes-aguardando-ok" style={{ color: "var(--color-accent-2-600)" }} className="mb-2">
            Aguardando OK de término das avaliações ({pendingOk.length})
          </h6>
          <div className="flex flex-col">
            {pendingOk.map((item) => (
              <div
                key={item.patientId}
                className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
                style={{ borderColor: "var(--color-divider)" }}
              >
                <div className="min-w-0">
                  <Link
                    href={`/terapeuta/paciente/${item.patientId}/anamnese`}
                    className="block truncate text-base font-medium text-ink no-underline hover:underline"
                  >
                    {item.patientName}
                  </Link>
                  <span className="text-xs text-ink-faint">
                    {item.sourceLabel} · {fmt(item.lastDate)}
                  </span>
                </div>
                <CompleteEvaluationsButton
                  patientId={item.patientId}
                  patientName={item.patientName}
                  variant="row"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {completed.length > 0 && (
        <details className="group">
          <summary className="mb-3 cursor-pointer list-none">
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="inline">
              Meus avaliados concluídos ({completed.length})
            </h6>
          </summary>
          <div className="flex flex-col">
            {completed.map((item) => (
              <div
                key={item.patientId}
                className="flex flex-wrap items-center justify-between gap-3 border-b py-3"
                style={{ borderColor: "var(--color-divider)" }}
              >
                <Link
                  href={`/terapeuta/paciente/${item.patientId}/anamnese`}
                  className="text-base font-medium text-ink no-underline hover:underline"
                >
                  {item.patientName}
                </Link>
                <CompleteEvaluationsButton
                  patientId={item.patientId}
                  patientName={item.patientName}
                  alreadyCompleted
                  statusLabel={item.statusLabel ?? `concluído em ${fmt(item.lastDate)}`}
                  variant="row"
                />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
