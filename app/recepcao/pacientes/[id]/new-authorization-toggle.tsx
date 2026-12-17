"use client";

// Botão "+ Nova guia" da seção fixa "Guias" (ficha do paciente) — abre o
// mesmo formulário/Server Action do passo 3 do onboarding, mas disponível em
// qualquer estágio do paciente, inclusive já ativo (renovação de guia).
import { useRef, useState } from "react";
import { StageActionForm } from "./stage-action-form";
import { AuthorizationFormFields, type AuthorizationInitial } from "./authorization-form-fields";
import { applyParsedGuide, EMPTY_AUTHORIZATION, GuidePdfPicker, readTypedValues } from "./guide-pdf-picker";
import { registerAuthorization } from "./stage-actions";

export function NewAuthorizationToggle({
  patientId,
  insurers,
}: {
  patientId: string;
  insurers: { id: string; name: string; procedures: { code: string; name: string }[] }[] | null;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<AuthorizationInitial>(EMPTY_AUTHORIZATION);
  const [version, setVersion] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const formArea = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setValues(EMPTY_AUTHORIZATION);
    setFile(null);
  };

  if (!open) {
    return (
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
        <svg width="16" height="16" viewBox="0 0 256 256" fill="none" aria-hidden>
          <path d="M128 40v176M40 128h176" stroke="currentColor" strokeWidth="24" strokeLinecap="round" />
        </svg>
        Nova guia
      </button>
    );
  }

  return (
    <div ref={formArea} className="flex flex-col gap-3">
      <GuidePdfPicker
        onRead={(picked, guide) => {
          setFile(picked);
          setValues(applyParsedGuide({ ...values, ...readTypedValues(formArea.current) }, guide));
          setVersion((v) => v + 1);
        }}
      />
      <StageActionForm
        key={version}
        action={(formData) => {
          if (file) formData.set("guide_pdf", file);
          return registerAuthorization(patientId, formData);
        }}
        submitLabel="Registrar guia"
        onSuccess={close}
      >
        <AuthorizationFormFields insurers={insurers} initial={values} />
      </StageActionForm>
      <button type="button" className="btn btn-link self-start" onClick={close}>
        Cancelar
      </button>
    </div>
  );
}
