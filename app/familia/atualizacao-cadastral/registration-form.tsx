"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast-provider";
import { formatCpfMask } from "@/lib/masks";
import { HEALTH_CONSENT_TEXT, NO_VALUE, type FamilyGap } from "@/lib/family-registration-pure";
import { GAP_CLASS } from "@/lib/patient-registration-gaps-pure";
import { saveRegistration } from "./actions";

type Values = Record<string, string>;
type FieldDef = {
  name: string;
  label: string;
  type?: string;
  inputMode?: "numeric" | "email";
  autoComplete?: string;
  maxLength?: number;
  optional?: boolean;
};

const ADDRESS: FieldDef[] = [
  { name: "address_cep", label: "CEP", inputMode: "numeric", autoComplete: "postal-code", maxLength: 9 },
  { name: "address_logradouro", label: "Rua ou avenida", autoComplete: "address-line1" },
  { name: "address_numero", label: "Número" },
  { name: "address_complemento", label: "Complemento (se houver)", autoComplete: "address-line2", optional: true },
  { name: "address_bairro", label: "Bairro" },
  { name: "address_cidade", label: "Cidade", autoComplete: "address-level2" },
  { name: "address_uf", label: "Estado (2 letras)", autoComplete: "address-level1", maxLength: 2 },
];

const HEALTH: { name: "medication" | "allergies" | "comorbidities"; label: string; none: string }[] = [
  { name: "medication", label: "Medicação em uso", none: "Não usa medicação" },
  { name: "allergies", label: "Alergias", none: "Não tem alergia" },
  { name: "comorbidities", label: "Outras condições de saúde", none: "Não tem outra condição" },
];

export function RegistrationForm({
  patientId,
  gaps,
  values,
  hasSiblings,
  healthConsentAt,
}: {
  patientId: string;
  gaps: FamilyGap[];
  values: Values;
  hasSiblings: boolean;
  healthConsentAt: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState<Values>(values);
  const [none, setNone] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(HEALTH.map((h) => [h.name, values[h.name] === NO_VALUE])),
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const set = (name: string, value: string) => setForm((f) => ({ ...f, [name]: value }));

  function field(f: FieldDef) {
    const missing = !f.optional && !values[f.name]?.trim();
    const problem = fieldErrors[f.name];
    return (
      <label key={f.name} className="flex flex-col gap-1 text-sm font-semibold text-ink">
        <span className="flex flex-wrap items-center justify-between gap-2">
          {f.label}
          {missing && <span className={`rounded-full border px-2 text-xs ${GAP_CLASS}`}>Falta preencher</span>}
        </span>
        <input
          name={f.name}
          type={f.type ?? "text"}
          inputMode={f.inputMode}
          autoComplete={f.autoComplete}
          maxLength={f.maxLength}
          value={form[f.name] ?? ""}
          onChange={(e) => set(f.name, f.name === "cpf" ? formatCpfMask(e.target.value) : e.target.value)}
          aria-invalid={!!problem}
          aria-describedby={problem ? `${f.name}-erro` : undefined}
          className="input min-h-11 text-base font-normal"
        />
        {problem && (
          <span id={`${f.name}-erro`} className="text-xs font-medium text-status-negative-text">
            {problem}
          </span>
        )}
      </label>
    );
  }

  function health(h: (typeof HEALTH)[number]) {
    const missing = gaps.includes(h.name);
    return (
      <div key={h.name} className="flex flex-col gap-1">
        <label htmlFor={h.name} className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-ink">
          {h.label}
          {missing && <span className={`rounded-full border px-2 text-xs ${GAP_CLASS}`}>Falta preencher</span>}
        </label>
        <textarea
          id={h.name}
          name={h.name}
          rows={2}
          maxLength={500}
          disabled={none[h.name]}
          value={none[h.name] ? "" : (form[h.name] === NO_VALUE ? "" : form[h.name])}
          onChange={(e) => set(h.name, e.target.value)}
          className="input text-base"
        />
        <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            name={`${h.name}_none`}
            className="h-5 w-5"
            checked={none[h.name]}
            onChange={(e) => setNone((n) => ({ ...n, [h.name]: e.target.checked }))}
          />
          {h.none}
        </label>
      </div>
    );
  }

  // Cada bloco só abre a lista de pendências para cima: o que falta aparece primeiro.
  const blocks = [
    {
      key: "contato",
      title: "Contato e documentos",
      missing: gaps.some((g) => g === "email" || g === "cpf" || g === "rg"),
      body: (
        <>
          {field({ name: "email", label: "Seu e-mail", type: "email", inputMode: "email", autoComplete: "email" })}
          <p className="m-0 -mt-2 text-xs text-ink-soft">Os códigos de acesso ao portal chegam neste e-mail.</p>
          {!values.cpf && field({ name: "cpf", label: "Seu CPF", inputMode: "numeric", maxLength: 14 })}
          {!values.rg && field({ name: "rg", label: "Seu RG", maxLength: 20 })}
        </>
      ),
    },
    { key: "endereco", title: "Endereço", missing: gaps.includes("address"), body: (
        <>
          {ADDRESS.map(field)}
          {hasSiblings && (
            <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
              <input type="checkbox" name="siblings" defaultChecked className="h-5 w-5" />
              Usar este endereço também para os irmãos
            </label>
          )}
        </>
      ),
    },
    {
      key: "saude",
      title: "Saúde da criança",
      missing: HEALTH.some((h) => gaps.includes(h.name)),
      body: (
        <>
          {HEALTH.map(health)}
          {healthConsentAt ? (
            <p className="m-0 text-xs text-ink-soft">
              Autorização dada em {new Date(healthConsentAt).toLocaleDateString("pt-BR", { timeZone: "America/Belem" })}.{" "}
              {HEALTH_CONSENT_TEXT}
            </p>
          ) : (
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                name="health_consent"
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-invalid={!!fieldErrors.health_consent}
              />
              <span>
                {HEALTH_CONSENT_TEXT}
                {fieldErrors.health_consent && (
                  <span className="mt-1 block text-xs font-medium text-status-negative-text">{fieldErrors.health_consent}</span>
                )}
              </span>
            </label>
          )}
        </>
      ),
    },
  ].sort((a, b) => Number(b.missing) - Number(a.missing));

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setError(null);
        setFieldErrors({});
        startTransition(async () => {
          const result = await saveRegistration(patientId, data);
          if (!result.success) {
            setError(result.error);
            setFieldErrors(result.fields ?? {});
            return;
          }
          toast("Cadastro atualizado. Obrigado!");
          router.push(`/familia?patient=${patientId}`);
        });
      }}
    >
      {blocks.map((b) => (
        <fieldset key={b.key} className="m-0 flex flex-col gap-3 rounded-2xl border border-paper-line bg-paper p-4">
          <legend className="px-1 text-base font-semibold text-ink">{b.title}</legend>
          {b.body}
        </fieldset>
      ))}
      {error && (
        <p role="alert" className="m-0 text-sm font-medium text-status-negative-text">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary min-h-12 text-base" disabled={isPending}>
        {isPending ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}
