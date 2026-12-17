"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateAnamneseSection } from "@/lib/anamnese-actions";
import { ANAMNESE_SECTIONS, type AnamneseFieldDef } from "@/lib/anamnese-fields";

/**
 * Ficha da anamnese já registrada, pensada para notebook de 14": lista de
 * rótulo/valor em coluna única (sem cards esticados), texto de 15 px, índice
 * lateral e edição no próprio lugar, uma seção por vez. Só quem conduziu a
 * anamnese recebe `canEdit` (a action confere de novo no servidor).
 */

const keyOf = (sectionId: string, fieldKey: string) => `${sectionId}.${fieldKey}`;

const inputClass =
  "mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2.5 text-[15px] leading-snug text-ink";

function PencilIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5z" />
    </svg>
  );
}

export function AnamneseRecord({
  patientId,
  values: initialValues,
  canEdit,
  conductedLabel,
  editedLabel,
  tcleHref,
  children,
}: {
  patientId: string;
  /** Valor atual de cada campo, chave `secao.campo`. */
  values: Record<string, string | null>;
  canEdit: boolean;
  /** "Registrada por Fulana em 17/12/2026, 17:17." */
  conductedLabel: string;
  /** "Editada por Fulana em 18/12/2026, 09:10." ou null. */
  editedLabel: string | null;
  tcleHref: string;
  /** Respostas da pré-anamnese (já renderizadas no servidor), recolhidas. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initialValues);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Texto digitado numa tentativa recusada pelo servidor: reaparece ao reabrir a seção.
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [isPending, startTransition] = useTransition();

  function save(sectionId: string, formData: FormData) {
    const section = ANAMNESE_SECTIONS.find((s) => s.id === sectionId);
    if (!section) return;
    const previous = values;
    const next = { ...values };
    for (const f of section.fields) next[keyOf(sectionId, f.key)] = String(formData.get(f.key) ?? "").trim() || null;

    setError(null);
    setDraft(null);
    setValues(next); // otimista: o valor novo aparece já
    setEditing(null);
    startTransition(async () => {
      const result = await updateAnamneseSection(patientId, sectionId, formData);
      if (!result.success) {
        setValues(previous); // o servidor recusou: desfaz e reabre a seção com o aviso
        setDraft(Object.fromEntries(section.fields.map((f) => [f.key, String(formData.get(f.key) ?? "")])));
        setEditing(sectionId);
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  const hasGap = (sectionId: string) => {
    const section = ANAMNESE_SECTIONS.find((s) => s.id === sectionId);
    return Boolean(section?.fields.some((f) => !values[keyOf(sectionId, f.key)]));
  };

  return (
    <div className="w-full space-y-4">
      {/* Barra do topo: contexto à esquerda, única ação em destaque à direita. */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-paper-line-strong bg-paper/60 px-4 py-3">
        <div className="min-w-0 text-[15px] text-ink-soft">
          <p>{conductedLabel}</p>
          {editedLabel && <p className="text-[13px]">{editedLabel}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-[13px] text-ink-soft sm:inline">Último passo</span>
          <Link href={tcleHref} className="btn btn-primary inline-flex no-underline">
            Abrir e imprimir o TCLE
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[170px_minmax(0,1fr)]">
        <nav aria-label="Seções da anamnese" className="hidden lg:block">
          <ul className="sticky top-[76px] flex flex-col gap-0.5">
            {ANAMNESE_SECTIONS.map((sec) => (
              <li key={sec.id}>
                <a
                  href={`#anamnese-${sec.id}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-md px-2.5 text-[14px] font-medium text-ink-soft no-underline hover:bg-paper-line/40 hover:text-accent"
                >
                  {sec.short}
                  {hasGap(sec.id) && <span role="img" aria-label="Há campos não informados" title="Há campos não informados" className="h-2 w-2 shrink-0 rounded-full bg-ink-soft/50" />}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-4">
          {children && (
            <details className="rounded-lg border border-paper-line-strong bg-paper/60">
              <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[15px] font-semibold text-ink">
                Respostas da família antes da consulta
              </summary>
              <div className="px-2 pb-2">{children}</div>
            </details>
          )}

          {ANAMNESE_SECTIONS.map((section) => {
            const isEditing = editing === section.id;
            return (
              <section
                key={section.id}
                id={`anamnese-${section.id}`}
                aria-labelledby={`anamnese-${section.id}-title`}
                className="scroll-mt-24 rounded-lg border border-paper-line-strong bg-paper/60"
              >
                <header className="flex items-center justify-between gap-2 border-b border-paper-line px-4">
                  <h3 id={`anamnese-${section.id}-title`} className="py-3 text-[16px] font-semibold text-ink">
                    {section.title}
                  </h3>
                  {canEdit && !isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setDraft(null);
                        setEditing(section.id);
                      }}
                      disabled={isPending}
                      aria-label={`Editar ${section.title}`}
                      title="Editar"
                      className="btn btn-ghost btn-icon text-ink-soft"
                    >
                      <PencilIcon />
                    </button>
                  )}
                </header>

                {isEditing ? (
                  <form
                    action={(fd) => save(section.id, fd)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setEditing(null);
                        setError(null);
                        setDraft(null);
                      }
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.requestSubmit();
                      }
                    }}
                    className="space-y-3 px-4 py-4"
                  >
                    {section.fields.map((f, i) => (
                      <EditField key={f.key} field={f} sectionId={section.id} value={draft?.[f.key] ?? values[keyOf(section.id, f.key)] ?? ""} autoFocus={i === 0} />
                    ))}
                    {error && (
                      <p role="alert" className="text-[14px] font-medium text-status-negative-text">
                        {error}
                      </p>
                    )}
                    <div className="flex items-center gap-3 pt-1">
                      <button type="submit" className="btn btn-primary" disabled={isPending}>
                        {isPending ? "Salvando…" : "Salvar"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setEditing(null);
                          setError(null);
                          setDraft(null);
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="divide-y divide-paper-line px-4">
                    {section.fields.map((f) => {
                      const value = values[keyOf(section.id, f.key)];
                      return (
                        <div key={f.key} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-4">
                          <dt className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">{f.label}</dt>
                          <dd className={value ? "whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink" : "text-[15px] text-ink-soft/80"}>
                            {value ?? "Não informado"}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EditField({ field, sectionId, value, autoFocus }: { field: AnamneseFieldDef; sectionId: string; value: string; autoFocus: boolean }) {
  const id = `edit-${sectionId}-${field.key}`;
  return (
    <div>
      <label htmlFor={id} className="text-[13px] font-semibold uppercase tracking-wide text-ink-soft">
        {field.label}
      </label>
      {field.multiline ? (
        <textarea id={id} name={field.key} rows={3} defaultValue={value} autoFocus={autoFocus} className={inputClass} />
      ) : (
        <input id={id} name={field.key} defaultValue={value} placeholder={field.placeholder} autoFocus={autoFocus} className={inputClass} />
      )}
      {field.column === "cid" && <p className="mt-1 text-[13px] text-ink-soft">Confira o CID no laudo médico. Pode digitar vários, separados por vírgula.</p>}
    </div>
  );
}
