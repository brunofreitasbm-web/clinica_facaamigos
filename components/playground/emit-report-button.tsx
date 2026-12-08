"use client";

import { useRef, useState, useTransition } from "react";
import { X } from "lucide-react";
import { draftPlaygroundReport, emitPlaygroundReport } from "@/lib/playground/report-actions";
import type { ReportDraft } from "@/lib/playground/report-draft-pure";

const CONNECTION_ERROR = "Sem resposta do servidor. Verifique a internet e tente de novo.";

function Field({ label, value, onChange, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
      {label}
      <textarea className="input w-full text-sm font-normal" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[44px] items-center gap-2 text-sm text-ink">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const SUMMARY = "min-h-[44px] cursor-pointer content-center text-sm font-semibold text-ink";

/**
 * Botão da lista de avaliações: abre o rascunho num painel lateral, a
 * supervisão revisa e emite o PDF.
 * shortcut: o rascunho vive só na tela (recarregar descarta); guardar em tabela se pedirem para continuar depois.
 */
export function EmitReportButton({ seriesId, patientName }: { seriesId: string; patientName: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const load = () => {
    setError(null);
    startTransition(async () => {
      const res = await draftPlaygroundReport(seriesId).catch(() => ({ success: false as const, error: CONNECTION_ERROR }));
      if (!res.success) return setError(res.error);
      setDraft(res.draft);
      setNotice(res.notice);
    });
  };

  const open = () => {
    dialog.current?.showModal();
    // Reabrir mantém o que já foi revisado.
    if (!draft && !pending) load();
  };

  const emit = () => {
    if (!draft) return;
    setError(null);
    startTransition(async () => {
      const res = await emitPlaygroundReport(seriesId, draft).catch(() => ({ success: false as const, error: CONNECTION_ERROR }));
      if (!res.success) return setError(res.error);
      setDocumentId(res.documentId);
    });
  };

  const patch = (change: Partial<ReportDraft>) => {
    setDocumentId(null);
    setDraft((d) => d && { ...d, ...change });
  };
  const patchAt = <K extends "domains" | "observations" | "referrals">(key: K, i: number, change: Partial<ReportDraft[K][number]>) =>
    patch({ [key]: draft![key].map((item, j) => (j === i ? { ...item, ...change } : item)) });

  return (
    <>
      <button type="button" className="btn btn-secondary text-sm" onClick={open} aria-label={`Emitir relatório em PDF de ${patientName}`}>
        Emitir relatório em PDF
      </button>
      <dialog
        ref={dialog}
        aria-label={`Relatório de ${patientName}`}
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-2xl border-0 p-0 backdrop:bg-black/40"
      >
        <div className="flex h-full flex-col bg-white">
          <header className="flex items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4">
            <div>
              <h3 className="m-0">Revisar relatório</h3>
              <p className="m-0 text-sm text-ink">{patientName}</p>
            </div>
            <button type="button" className="btn btn-ghost" aria-label="Fechar" onClick={() => dialog.current?.close()}>
              <X size={20} />
            </button>
          </header>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            {!draft && pending && (
              <div role="status" className="flex flex-col gap-3">
                <p className="m-0 text-sm text-ink">Redigindo o rascunho. Pode levar até 1 minuto.</p>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-neutral-100" />
                ))}
              </div>
            )}
            {draft && (
              <>
                {notice && (
                  <p role="alert" className="m-0 text-sm font-semibold text-status-pending-text">
                    {notice}
                  </p>
                )}
                <Field label="Descrição da demanda" rows={6} value={draft.demand} onChange={(demand) => patch({ demand })} />
                <Field
                  label="Para a família: o que já faz"
                  value={draft.family.done}
                  onChange={(done) => patch({ family: { ...draft.family, done } })}
                />
                <Field
                  label="Para a família: em desenvolvimento"
                  value={draft.family.developing}
                  onChange={(developing) => patch({ family: { ...draft.family, developing } })}
                />
                <Field
                  label="Para a família: o que precisa aprender"
                  value={draft.family.toLearn}
                  onChange={(toLearn) => patch({ family: { ...draft.family, toLearn } })}
                />

                <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                  <legend className="mb-1 text-sm font-semibold text-ink">Encaminhamentos (marque os que entram)</legend>
                  {draft.referrals.length === 0 && <p className="m-0 text-sm text-ink">Nenhum sugerido por esta pontuação.</p>}
                  {draft.referrals.map((r, i) => (
                    <div key={r.name} className="flex flex-col gap-1">
                      <Check label={r.name} checked={r.include} onChange={(include) => patchAt("referrals", i, { include })} />
                      {r.include && (
                        <textarea
                          className="input w-full text-sm"
                          rows={3}
                          aria-label={`Motivo: ${r.name}`}
                          value={r.text}
                          onChange={(e) => patchAt("referrals", i, { text: e.target.value })}
                        />
                      )}
                    </div>
                  ))}
                </fieldset>

                <details>
                  <summary className={SUMMARY}>Textos por domínio ({draft.domains.length})</summary>
                  <div className="flex flex-col gap-4 pt-2">
                    {draft.domains.map((d, i) => (
                      <div key={d.key} className="flex flex-col gap-2">
                        <Field label={d.label} value={d.detail} onChange={(detail) => patchAt("domains", i, { detail })} />
                        {d.recommendation !== null && (
                          <Field
                            label="Recomendação"
                            value={d.recommendation}
                            onChange={(recommendation) => patchAt("domains", i, { recommendation })}
                          />
                        )}
                        {d.goal !== null && (
                          <Field label="Objetivo geral do PEI" rows={2} value={d.goal} onChange={(goal) => patchAt("domains", i, { goal })} />
                        )}
                      </div>
                    ))}
                  </div>
                </details>

                <details>
                  <summary className={SUMMARY}>Observações das visitas ({draft.observations.length})</summary>
                  <div className="flex flex-col gap-3 pt-2">
                    <p className="m-0 text-sm text-ink">Apague o texto de uma observação para deixá-la fora do relatório.</p>
                    {draft.observations.map((o, i) => (
                      <Field key={i} label={o.byline} rows={4} value={o.text} onChange={(text) => patchAt("observations", i, { text })} />
                    ))}
                  </div>
                </details>

                <details>
                  <summary className={SUMMARY}>Identificação e apêndice</summary>
                  <div className="flex flex-col gap-3 pt-2">
                    <Field label="Solicitante" rows={1} value={draft.requester} onChange={(requester) => patch({ requester })} />
                    <Field label="Finalidade" rows={2} value={draft.purpose} onChange={(purpose) => patch({ purpose })} />
                    <Check
                      label="Incluir o apêndice com o Plano de Ensino Individualizado (PEI)"
                      checked={draft.includePlan}
                      onChange={(includePlan) => patch({ includePlan })}
                    />
                  </div>
                </details>
              </>
            )}
          </div>

          <footer className="flex flex-col gap-2 border-t border-neutral-200 px-5 py-3">
            {error && (
              <p role="alert" className="m-0 text-sm font-semibold text-status-negative-text">
                {error}
              </p>
            )}
            {documentId ? (
              <a className="btn btn-primary no-underline" href={`/api/arquivos/documento/${documentId}`} target="_blank" rel="noreferrer">
                Abrir PDF
              </a>
            ) : draft ? (
              <button type="button" className="btn btn-primary" disabled={pending} onClick={emit}>
                {pending ? "Gerando PDF..." : "Emitir PDF"}
              </button>
            ) : (
              error && (
                <button type="button" className="btn btn-primary" disabled={pending} onClick={load}>
                  Tentar de novo
                </button>
              )
            )}
          </footer>
        </div>
      </dialog>
    </>
  );
}
