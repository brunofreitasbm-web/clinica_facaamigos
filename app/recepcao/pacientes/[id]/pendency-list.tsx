"use client";

import { useState } from "react";
import { pillDocumentCategory, type PatientPill, type PillTone } from "@/lib/patient-pills-pure";
import { DocumentUploadForm } from "@/components/prontuario/document-upload-form";

/** Vermelho = agir hoje, âmbar = falta algo, azul = em andamento. */
const TONE_STYLE: Record<PillTone, { pill: string; dot: string }> = {
  urgent: { pill: "bg-status-negative-soft text-status-negative-text", dot: "bg-status-negative-text" },
  missing: { pill: "bg-status-pending-soft text-status-pending-text", dot: "bg-status-pending-text" },
  progress: { pill: "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300", dot: "bg-sky-600 dark:bg-sky-400" },
};

/** Avisa a seção de cadastro (irmã na ficha) para abrir a edição já no campo que falta. */
export const EDIT_REGISTRATION_EVENT = "cadastro:editar";

/**
 * Cada pendência traz a ação ao lado: documento → "Anexar" (já na categoria certa),
 * e-mail → "Preencher" (abre a edição no campo). As demais têm painel próprio logo abaixo.
 */
export function PendencyList({ patientId, pills }: { patientId: string; pills: PatientPill[] }) {
  const [attaching, setAttaching] = useState<string | null>(null);

  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 lg:grid-cols-2 2xl:grid-cols-3">
      {pills.map((pill) => {
        const tone = TONE_STYLE[pill.tone];
        const category = pillDocumentCategory(pill.key);
        const isEmail = pill.key === "email";
        return (
          <li key={pill.key} className="flex flex-wrap items-center gap-2 text-sm text-ink">
            <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ${tone.pill}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
              {pill.label}
            </span>
            <span className="text-ink-soft">{pill.detail}</span>
            {category && attaching !== pill.key && (
              <button type="button" onClick={() => setAttaching(pill.key)} className="btn btn-secondary text-xs">
                Anexar
              </button>
            )}
            {isEmail && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent(EDIT_REGISTRATION_EVENT, { detail: { field: "guardian_email" } }))}
                className="btn btn-secondary text-xs"
              >
                Preencher
              </button>
            )}
            {category && attaching === pill.key && (
              <div className="w-full">
                <DocumentUploadForm patientId={patientId} defaultCategory={category} defaultOpen onClose={() => setAttaching(null)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
