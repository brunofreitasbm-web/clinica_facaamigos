import Link from "next/link";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import type { Supa } from "@/lib/supa";

type Row = { patient_id: string; starts_at: string; patients: { full_name: string } | { full_name: string }[] | null };

/** Home do Avaliador: pacientes que ele já avaliou, mesmo sem sessão hoje. Recolhido para não poluir a tela. */
export async function MeusAvaliadosSection({ supabase, therapistId }: { supabase: Supa; therapistId: string }) {
  const { data } = await supabase
    .from("appointments")
    .select("patient_id, starts_at, patients(full_name)")
    .eq("therapist_id", therapistId)
    .eq("is_evaluation", true)
    .eq("status", "realizada")
    .order("starts_at", { ascending: false })
    .limit(200);

  const seen = new Set<string>();
  const rows = ((data ?? []) as Row[]).filter((r) => (seen.has(r.patient_id) ? false : (seen.add(r.patient_id), true)));
  if (rows.length === 0) return null;

  const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit" });

  return (
    <details className="group">
      <summary className="mb-3 cursor-pointer list-none">
        <h6 style={{ color: "var(--color-accent-2-600)" }} className="inline">
          Meus avaliados ({rows.length})
        </h6>
      </summary>
      <div className="flex flex-col">
        {rows.map((r) => {
          const p = Array.isArray(r.patients) ? r.patients[0] : r.patients;
          return (
            <Link
              key={r.patient_id}
              href={`/terapeuta/paciente/${r.patient_id}/anamnese`}
              className="flex items-center justify-between gap-3 border-b py-3 text-base no-underline"
              style={{ borderColor: "var(--color-divider)" }}
            >
              <span className="font-medium text-ink">{p?.full_name ?? "Paciente"}</span>
              <span className="tag-status st-realizada">avaliado em {fmt(r.starts_at)}</span>
            </Link>
          );
        })}
      </div>
    </details>
  );
}
