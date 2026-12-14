"use client";

import { useState, useTransition } from "react";
import { FilePlus2 } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import {
  DOCUMENT_REQUEST_STATUS_LABEL,
  DOCUMENT_REQUEST_TYPES,
  DOCUMENT_REQUEST_TYPE_LABEL,
  type DocumentRequestStatus,
  type DocumentRequestType,
} from "@/lib/document-requests-pure";
import { createFamilyDocumentRequest } from "./actions";
import { DocumentOpenButton } from "./document-open-button";

export type FamilyDocumentRequestItem = {
  id: string;
  requestType: DocumentRequestType;
  note: string | null;
  status: DocumentRequestStatus;
  documentId: string | null;
  staffNote: string | null;
  createdAt: string;
};

export function DocumentRequestsCard({
  patientId,
  guardianId,
  initialRequests,
}: {
  patientId: string;
  guardianId: string | null;
  initialRequests: FamilyDocumentRequestItem[];
}) {
  const [open, setOpen] = useState(false);
  const [requestType, setRequestType] = useState<DocumentRequestType>("declaracao_comparecimento");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!guardianId) return null;

  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Solicitações de declarações e relatórios
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm inline-flex items-center gap-1.5 text-xs"
          onClick={() => {
            setOpen((v) => !v);
            setError(null);
            setSuccess(false);
          }}
        >
          <FilePlus2 size={14} aria-hidden />
          {open ? "Fechar" : "Solicitar declaração ou relatório"}
        </button>
      </div>

      {open && (
        <form
          className="card flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setSuccess(false);
            startTransition(async () => {
              const res = await createFamilyDocumentRequest(patientId, guardianId, requestType, note);
              if (!res.success) {
                setError(res.error);
                return;
              }
              setNote("");
              setOpen(false);
              setSuccess(true);
            });
          }}
        >
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de documento">
            {DOCUMENT_REQUEST_TYPES.map((t) => {
              const active = requestType === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRequestType(t)}
                  className={`btn btn-sm rounded-full text-xs ${active ? "btn-primary" : "btn-secondary"}`}
                >
                  {DOCUMENT_REQUEST_TYPE_LABEL[t]}
                </button>
              );
            })}
          </div>

          <textarea
            className="input text-sm"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Algum detalhe? (ex.: datas da declaração, nome da escola ou convênio)"
            disabled={pending}
          />

          {error && (
            <p role="alert" className="m-0 text-xs" style={{ color: "var(--status-falta)" }}>
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
              {pending ? "Enviando…" : "Enviar solicitação"}
            </button>
          </div>
        </form>
      )}

      {success && (
        <p role="status" className="m-0 text-xs font-medium" style={{ color: "var(--color-teal-700)" }}>
          Solicitação enviada! Você pode acompanhar o andamento aqui abaixo.
        </p>
      )}

      {initialRequests.length > 0 && (
        <div className="flex flex-col gap-2">
          {initialRequests.map((req) => (
            <div
              key={req.id}
              className="card flex flex-wrap items-center justify-between gap-2"
              style={{ padding: "12px 16px" }}
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-ink">
                  {DOCUMENT_REQUEST_TYPE_LABEL[req.requestType] ?? req.requestType}
                </div>
                <div className="text-xs text-ink-soft">
                  Pedido em {new Date(req.createdAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                  {req.note ? ` · ${req.note}` : ""}
                </div>
                {req.staffNote && <div className="mt-0.5 text-xs text-ink-soft">Retorno: {req.staffNote}</div>}
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`tag-status text-xs ${
                    req.status === "disponivel"
                      ? "st-realizada"
                      : req.status === "recusado"
                        ? "st-falta"
                        : "st-agendada"
                  }`}
                >
                  {DOCUMENT_REQUEST_STATUS_LABEL[req.status] ?? req.status}
                </span>
                {req.status === "disponivel" && req.documentId && <DocumentOpenButton documentId={req.documentId} />}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
