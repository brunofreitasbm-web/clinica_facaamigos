"use client";

import { useState, useTransition } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import { setPatientArchived } from "@/app/recepcao/pacientes/[id]/gestao/actions";

/** Inativar (ou reativar) o paciente sem sair do prontuário. Inativo = status "arquivado". */
export function InactivatePatientButton({ patientId, inactive }: { patientId: string; inactive: boolean }) {
  const [isInactive, setInactive] = useState(inactive);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const onClick = () => {
    const next = !isInactive;
    const msg = next
      ? "Inativar este paciente? Ele deixa de aparecer nas listas ativas e pode ser reativado depois."
      : "Reativar este paciente?";
    if (!confirm(msg)) return;
    setError(null);
    setInactive(next); // otimista: desfaz se o servidor recusar
    startTransition(async () => {
      const res = await setPatientArchived(patientId, next);
      if (!res.success) {
        setInactive(!next);
        setError(res.error ?? "Não foi possível concluir. Tente de novo.");
      }
    });
  };

  return (
    <div className="flex items-center gap-2">
      {isInactive && <span className="tag-status st-cancelada text-xs">Inativo</span>}
      <button type="button" className="btn btn-secondary text-xs" disabled={isPending} onClick={onClick}>
        {isInactive ? <ArchiveRestore size={14} /> : <Archive size={14} />}
        {isPending ? "Salvando…" : isInactive ? "Reativar paciente" : "Inativar paciente"}
      </button>
      {error && <span role="alert" className="text-xs text-status-negative-text">{error}</span>}
    </div>
  );
}
