"use client";

import { useState, useTransition } from "react";
import { parseAuthorizedGuidePdf } from "@/app/recepcao/rascunhos/draft-pipeline-actions";
import { AuthorizationFormFields, type AuthorizationInitial, type InsurerOption } from "./authorization-form-fields";
import { StageActionForm } from "./stage-action-form";
import { registerAuthorization } from "./stage-actions";

function missingFields(v: AuthorizationInitial): string[] {
  return [
    !v.insurerId && "plano de saúde",
    !v.procedures.some((p) => p.code && p.sessions) && "procedimento e sessões",
    !v.validTo && "validade",
  ].filter((x): x is string => Boolean(x));
}

const br = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Passo "Registrar guia": guia já lida vira um resumo com um clique para confirmar; faltando dado,
 * o formulário abre preenchido com o que se sabe. Anexar o PDF lê e preenche (sem IA).
 */
export function GuideStep({
  patientId,
  insurers,
  initial,
}: {
  patientId: string;
  insurers: InsurerOption[];
  initial: AuthorizationInitial;
}) {
  const [values, setValues] = useState(initial);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(missingFields(initial).length > 0);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const missing = missingFields(values);

  const onPickFile = (picked: File | undefined) => {
    if (!picked) return;
    setFile(picked);
    setNote(null);
    const formData = new FormData();
    formData.set("file", picked);
    startReading(async () => {
      const result = await parseAuthorizedGuidePdf(formData);
      if (!result.success) {
        setNote(result.error);
        setEditing(true);
        return;
      }
      const g = result.guide;
      const next: AuthorizationInitial = {
        ...values,
        guideNumber: g.guideNumber ?? values.guideNumber,
        procedures: g.procedures.length ? g.procedures.map((p) => ({ code: p.code, sessions: String(p.quantity) })) : values.procedures,
        validFrom: g.authorizedOn ?? values.validFrom,
        validTo: g.validUntil ?? values.validTo,
        password: g.password ?? values.password,
        passwordValidUntil: g.validUntil ?? values.passwordValidUntil,
      };
      setValues(next);
      setVersion((v) => v + 1);
      setEditing(missingFields(next).length > 0 || g.warnings.length > 0);
      setNote(g.warnings.join(" ") || "Guia lida do PDF. Confira antes de salvar.");
    });
  };

  const submit = (formData: FormData) => {
    if (file) formData.set("guide_pdf", file);
    return registerAuthorization(patientId, formData);
  };

  return (
    <div className="flex flex-col gap-3 text-sm">
      {missing.length > 0 && (
        <p role="status" className="font-semibold text-status-pending-text">
          Falta {missing.join(", ")}.
        </p>
      )}

      <label className="flex flex-col gap-1 font-medium text-ink-soft">
        Anexar PDF da guia (preenche sozinho)
        <input type="file" accept="application/pdf,.pdf" disabled={reading} onChange={(e) => onPickFile(e.target.files?.[0])} className="input" />
      </label>
      {(reading || note) && (
        <p role="status" className="text-ink-soft">
          {reading ? "Lendo a guia…" : note}
        </p>
      )}

      <StageActionForm
        key={version}
        action={submit}
        submitLabel={editing ? "Registrar guia" : "Confirmar guia"}
        errorExtra={(error) =>
          error.includes("já está registrada") ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="confirm_shared_guide" />
              Guia compartilhada com outro paciente — confirmo
            </label>
          ) : null
        }
      >
        {!editing && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-ink-soft">Plano</dt>
            <dd className="text-ink">{insurers.find((i) => i.id === values.insurerId)?.name}</dd>
            <dt className="text-ink-soft">Guia</dt>
            <dd className="text-ink">{values.guideNumber || "sem número"}</dd>
            <dt className="text-ink-soft">Sessões</dt>
            <dd className="text-ink">{values.procedures.map((p) => `${p.code} × ${p.sessions}`).join(", ")}</dd>
            <dt className="text-ink-soft">Vigência</dt>
            <dd className="text-ink">
              {br(values.validFrom)} a {br(values.validTo)}
            </dd>
            {values.password && (
              <>
                <dt className="text-ink-soft">Senha</dt>
                <dd className="text-ink">{values.password}</dd>
              </>
            )}
          </dl>
        )}
        {/* Os campos continuam no formulário quando escondidos: o resumo envia os mesmos valores. */}
        <div className={editing ? "flex flex-col gap-3" : "hidden"}>
          <AuthorizationFormFields insurers={insurers} initial={values} hideSharedCheckbox />
        </div>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost self-start">
            Corrigir
          </button>
        )}
      </StageActionForm>
    </div>
  );
}
