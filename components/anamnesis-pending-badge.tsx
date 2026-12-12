import { Suspense } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { requireStaff } from "@/lib/require-staff";
import { createAdminClient } from "@/lib/supabase/admin";

/** A RLS da tabela só libera service_role, por isso o portão de equipe antes do client admin. */
async function countPendingAnamnesis(): Promise<number | null> {
  try {
    if (!(await requireStaff()).ok) return null;
    const { count } = await createAdminClient()
      .from("anamnesis_scheduling_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "pendente_supervisor");
    return count;
  } catch (err) {
    console.error("[AnamnesisPendingBadge]", err);
    return null;
  }
}

/**
 * Aprovar/rejeitar laudo de anamnese é decisão clínica — fica só no painel
 * de Triagens da Supervisão. Aqui a recepção só
 * vê quantas solicitações estão esperando, sem poder decidir.
 */
export function AnamnesisPendingBadge() {
  return (
    <Suspense fallback={null}>
      <PendingBadge />
    </Suspense>
  );
}

async function PendingBadge() {
  const count = await countPendingAnamnesis();

  if (count === null || count === 0) return null;

  return (
    <div className="mb-6 rounded-lg border border-status-pending bg-status-pending-soft/90 p-3.5 shadow-2xs transition-all" role="alert" aria-live="polite">
      <Link
        href="/supervisao"
        className="flex items-center justify-between gap-3 text-sm no-underline text-status-pending-text hover:text-status-pending-text"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck size={18} className="text-status-pending-text shrink-0" />
          <span className="font-medium">
            <strong>{count}</strong> {count === 1 ? "solicitação de anamnese aguardando" : "solicitações de anamnese aguardando"} validação clínica na Supervisão
          </span>
        </div>
        <span className="text-xs font-semibold text-status-pending-text underline shrink-0 hover:text-status-pending-text">
          Ver na Supervisão →
        </span>
      </Link>
    </div>
  );
}

