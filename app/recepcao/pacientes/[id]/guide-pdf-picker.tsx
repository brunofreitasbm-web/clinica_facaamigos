"use client";

// "Anexar PDF da guia": lê o PDF no servidor (parseAuthorizedGuidePdf, sem IA) e devolve o que
// achou para a tela pré-preencher nº da guia, senha, procedimentos/sessões e validade. Só leitura:
// nada é gravado até a recepção confirmar o formulário. Compartilhado por todas as telas que
// cadastram guia nova.
import { useState, useTransition } from "react";
import { parseAuthorizedGuidePdf } from "@/app/recepcao/rascunhos/draft-pipeline-actions";
import type { ParsedAuthorizedGuide } from "@/lib/authorized-guide-parser";
import type { AuthorizationInitial } from "./authorization-form-fields";

export const EMPTY_AUTHORIZATION: AuthorizationInitial = {
  insurerId: "",
  guideNumber: "",
  procedures: [],
  validFrom: "",
  validTo: "",
  password: "",
  passwordValidUntil: "",
  cid: "",
};

/** Aplica o que foi lido do PDF sobre os valores atuais; campo não lido mantém o que já estava. */
export function applyParsedGuide(base: AuthorizationInitial, g: ParsedAuthorizedGuide): AuthorizationInitial {
  return {
    ...base,
    guideNumber: g.guideNumber ?? base.guideNumber,
    procedures: g.procedures.length ? g.procedures.map((p) => ({ code: p.code, sessions: String(p.quantity) })) : base.procedures,
    validFrom: g.authorizedOn ?? base.validFrom,
    validTo: g.validUntil ?? base.validTo,
    password: g.password ?? base.password,
    passwordValidUntil: g.validUntil ?? base.passwordValidUntil,
  };
}

/** Lê do formulário o que a recepção já digitou e não vem do PDF (plano e CID), para não perder ao preencher. */
export function readTypedValues(root: HTMLElement | null): Pick<AuthorizationInitial, "insurerId" | "cid"> {
  const field = (name: string) => root?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value ?? "";
  return { insurerId: field("insurer_id"), cid: field("cid") };
}

export function GuidePdfPicker({
  onRead,
  label = "Anexar PDF da guia (preenche sozinho)",
}: {
  onRead: (file: File, guide: ParsedAuthorizedGuide) => void;
  label?: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, startReading] = useTransition();

  const pick = (file: File | undefined) => {
    if (!file) return;
    setNote(null);
    setFailed(false);
    const formData = new FormData();
    formData.set("file", file);
    startReading(async () => {
      const result = await parseAuthorizedGuidePdf(formData);
      if (!result.success) {
        setFailed(true);
        setNote(result.error);
        return;
      }
      onRead(file, result.guide);
      setNote(result.guide.warnings.join(" ") || "Guia lida do PDF. Confira antes de salvar.");
    });
  };

  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex flex-col gap-1 font-medium text-ink-soft">
        {label}
        <input
          type="file"
          accept="application/pdf,.pdf"
          disabled={reading}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
          className="input"
        />
      </label>
      {(reading || note) && (
        <p role={failed ? "alert" : "status"} className={failed ? "m-0 font-semibold text-status-negative-text" : "m-0 text-ink-soft"}>
          {reading ? "Lendo a guia…" : note}
        </p>
      )}
    </div>
  );
}
