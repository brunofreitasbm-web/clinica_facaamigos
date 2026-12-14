"use client";

import { useEffect, useState, useTransition } from "react";
import { FileText, Upload } from "lucide-react";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import {
  DOCUMENT_REQUEST_STATUS_LABEL,
  DOCUMENT_REQUEST_TYPE_LABEL,
} from "@/lib/document-requests-pure";
import {
  listPendingDocumentRequests,
  updateFamilyDocumentRequest,
  type PendingDocumentRequest,
} from "./document-request-actions";

/** Fila inline na Supervisão para atender solicitações de declarações e relatórios da família. */
export function DocumentRequestsSection() {
  const [items, setItems] = useState<PendingDocumentRequest[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [staffNote, setStaffNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    void listPendingDocumentRequests().then(setItems);
  }, []);

  if (items === null || items.length === 0) return null;

  return (
    <details open className="group">
      <summary
        className="mb-2 flex cursor-pointer list-none items-center gap-2 text-sm font-semibold"
        style={{ color: "var(--color-accent-2-600)" }}
      >
        <span aria-hidden className="transition-transform group-open:rotate-90">▸</span>
        <FileText size={15} aria-hidden />
        Solicitações de declarações e relatórios da família · {items.length}
      </summary>

      {error && (
        <p role="alert" className="mb-2 text-xs text-status-negative-text">
          {error}
        </p>
      )}

      <div className="flex flex-col">
        {items.map((req) => {
          const isOpen = activeId === req.id;
          return (
            <div
              key={req.id}
              className="flex flex-col gap-2 border-b py-3 text-sm"
              style={{ borderColor: "var(--color-divider)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium">
                    {req.patientName} · {DOCUMENT_REQUEST_TYPE_LABEL[req.requestType]}
                  </div>
                  <div className="text-xs text-ink-soft">
                    Pedido em {new Date(req.createdAt).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE })}
                    {req.note ? ` · ${req.note}` : ""}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="tag-status st-agendada text-xs">
                    {DOCUMENT_REQUEST_STATUS_LABEL[req.status]}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm text-xs"
                    onClick={() => {
                      setActiveId(isOpen ? null : req.id);
                      setStaffNote("");
                      setFile(null);
                      setError(null);
                    }}
                  >
                    {isOpen ? "Fechar" : "Atender"}
                  </button>
                </div>
              </div>

              {isOpen && (
                <form
                  className="flex flex-col gap-2 rounded-md border border-divider bg-surface p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setError(null);
                    const fd = new FormData();
                    fd.set("status", file ? "disponivel" : "em_preparo");
                    if (staffNote.trim()) fd.set("staff_note", staffNote.trim());
                    if (file) fd.set("file", file);
                    startTransition(async () => {
                      const res = await updateFamilyDocumentRequest(req.id, fd);
                      if (!res.success) {
                        setError(res.error);
                        return;
                      }
                      setActiveId(null);
                      setStaffNote("");
                      setFile(null);
                      setItems(await listPendingDocumentRequests());
                    });
                  }}
                >
                  <input
                    type="text"
                    className="input text-xs"
                    placeholder="Observação para a família (opcional)"
                    value={staffNote}
                    onChange={(e) => setStaffNote(e.target.value)}
                    disabled={pending}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="btn btn-secondary btn-sm inline-flex cursor-pointer items-center gap-1.5 text-xs">
                      <Upload size={13} aria-hidden />
                      {file ? file.name : "Anexar PDF/imagem final"}
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                    <button type="submit" className="btn btn-primary btn-sm text-xs" disabled={pending}>
                      {pending
                        ? "Salvando…"
                        : file
                          ? "Liberar documento para a família"
                          : "Marcar em preparo"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
