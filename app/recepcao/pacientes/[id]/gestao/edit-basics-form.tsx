"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { updatePatientBasics } from "./actions";
import { GAP_CLASS, type GapKey } from "@/lib/patient-registration-gaps-pure";

/** Endereço do paciente (colunas patients.address_*). */
export type PatientAddress = {
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
};

/** Pendência do cadastro → primeiro campo do formulário que a resolve. */
const FIRST_FIELD: Partial<Record<GapKey, string>> = {
  birth_date: "birth_date",
  phone: "phone",
  email: "guardian_email",
  address: "address_cep",
  cid: "cid",
  complaint: "complaint",
  support_level: "support_level",
  comorbidities: "comorbidities",
  medication: "medication",
  allergies: "allergies",
};

function Field({
  label,
  gap,
  className = "",
  children,
}: {
  label: string;
  gap?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label className="text-xs font-medium uppercase tracking-wide text-ink-soft">
        {label}
        {gap && <span className="ml-1 normal-case text-status-negative-text">· falta preencher</span>}
      </label>
      {children}
    </div>
  );
}

export function EditBasicsForm({
  patientId,
  fullName,
  birthDate,
  phone,
  email,
  guardianId,
  complaint,
  cid,
  supportLevel,
  medication,
  allergies,
  comorbidities,
  entrySource,
  address,
  gaps = [],
  focusField = null,
  onDone,
}: {
  patientId: string;
  fullName: string;
  birthDate: string;
  phone: string | null;
  email?: string | null;
  guardianId: string | null;
  complaint: string | null;
  cid: string | null;
  supportLevel: string | null;
  medication: string | null;
  allergies: string | null;
  comorbidities: string | null;
  entrySource: string | null;
  address?: PatientAddress;
  /** Campos vazios: o input fica em vermelho claro para a recepção ver o que falta. */
  gaps?: GapKey[];
  /** Campo (atributo name) que recebe o foco ao abrir; sem ele, o primeiro campo pendente. */
  focusField?: string | null;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const byName = (n: string) => form.querySelector<HTMLInputElement>(`[name="${n}"]:not([disabled])`);
    const firstGap = gaps.map((g) => FIRST_FIELD[g]).find((n) => n && byName(n));
    (byName(focusField ?? "") ?? (firstGap ? byName(firstGap) : null) ?? byName("full_name"))?.focus();
    // Só ao abrir o formulário: salvar não deve roubar o foco de novo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const has = (k: GapKey) => gaps.includes(k);
  const cls = (k: GapKey) => `input mt-1 ${has(k) ? GAP_CLASS : ""}`;
  const addressGap = has("address");
  const addrCls = (v: string | null | undefined) => `input mt-1 ${addressGap && !v?.trim() ? GAP_CLASS : ""}`;

  return (
    <form
      ref={formRef}
      className="grid grid-cols-2 items-end gap-3 rounded-md border border-paper-line-strong bg-paper px-4 py-3 lg:grid-cols-4 2xl:grid-cols-6"
      action={(formData) => {
        setError(null);
        startTransition(async () => {
          const result = await updatePatientBasics(patientId, formData);
          if (!result.success) {
            setError(result.error);
            return;
          }
          onDone();
        });
      }}
    >
      <Field label="Nome" className="col-span-2">
        <input name="full_name" required defaultValue={fullName} className="input mt-1" />
      </Field>
      <Field label="Nascimento" gap={has("birth_date")}>
        <input name="birth_date" type="date" required defaultValue={birthDate} className={cls("birth_date")} />
      </Field>
      <Field label="Origem">
        <input name="entry_source" defaultValue={entrySource ?? ""} placeholder="WhatsApp, indicação…" className="input mt-1" />
      </Field>
      <Field label="Telefone do responsável" gap={has("phone")}>
        <input name="phone" defaultValue={phone ?? ""} disabled={!guardianId} className={cls("phone")} />
        <input type="hidden" name="guardian_id" value={guardianId ?? ""} />
      </Field>
      <Field label="E-mail do responsável" gap={has("email")}>
        <input name="guardian_email" type="email" defaultValue={email ?? ""} disabled={!guardianId} className={cls("email")} />
      </Field>

      <Field label="CEP" gap={addressGap && !address?.cep?.trim()}>
        <input name="address_cep" defaultValue={address?.cep ?? ""} placeholder="00000-000" className={addrCls(address?.cep)} />
      </Field>
      <Field label="Logradouro" className="col-span-2" gap={addressGap && !address?.logradouro?.trim()}>
        <input name="address_logradouro" defaultValue={address?.logradouro ?? ""} className={addrCls(address?.logradouro)} />
      </Field>
      <Field label="Número" gap={addressGap && !address?.numero?.trim()}>
        <input name="address_numero" defaultValue={address?.numero ?? ""} className={addrCls(address?.numero)} />
      </Field>
      <Field label="Complemento">
        <input name="address_complemento" defaultValue={address?.complemento ?? ""} className="input mt-1" />
      </Field>
      <Field label="Bairro" gap={addressGap && !address?.bairro?.trim()}>
        <input name="address_bairro" defaultValue={address?.bairro ?? ""} className={addrCls(address?.bairro)} />
      </Field>
      <Field label="Cidade" gap={addressGap && !address?.cidade?.trim()}>
        <input name="address_cidade" defaultValue={address?.cidade ?? ""} className={addrCls(address?.cidade)} />
      </Field>
      <Field label="UF" gap={addressGap && !address?.uf?.trim()}>
        <input name="address_uf" maxLength={2} defaultValue={address?.uf ?? ""} placeholder="PA" className={`${addrCls(address?.uf)} uppercase`} />
      </Field>

      <Field label="Queixa principal" className="col-span-2" gap={has("complaint")}>
        <input name="complaint" defaultValue={complaint ?? ""} className={cls("complaint")} />
      </Field>
      <Field label="CID" gap={has("cid")}>
        <input name="cid" defaultValue={cid ?? ""} className={cls("cid")} />
      </Field>
      <Field label="Nível de suporte" gap={has("support_level")}>
        <input name="support_level" defaultValue={supportLevel ?? ""} placeholder="1, 2 ou 3" className={cls("support_level")} />
      </Field>
      <Field label="Comorbidades" className="col-span-2" gap={has("comorbidities")}>
        <input name="comorbidities" defaultValue={comorbidities ?? ""} className={cls("comorbidities")} />
      </Field>
      <Field label="Medicação e uso" className="col-span-2" gap={has("medication")}>
        <input name="medication" defaultValue={medication ?? ""} className={cls("medication")} />
      </Field>
      <Field label="Alergias" className="col-span-2" gap={has("allergies")}>
        <input name="allergies" defaultValue={allergies ?? ""} className={cls("allergies")} />
      </Field>

      <div className="col-span-full flex items-center gap-3">
        <button type="submit" disabled={isPending} className="btn btn-primary text-xs">
          {isPending ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" className="btn btn-ghost text-xs" onClick={onDone}>
          Cancelar
        </button>
        {error && <p className="m-0 text-xs text-status-negative-text">{error}</p>}
      </div>
    </form>
  );
}
