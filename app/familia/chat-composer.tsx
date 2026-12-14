"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Paperclip, X } from "lucide-react";
import { markPortalMessagesRead, sendCoordinationMessageForm } from "./actions";
import {
  MAX_CHAT_ATTACHMENT_BYTES,
  PORTAL_CHAT_SUBJECTS,
  PORTAL_CHAT_SUBJECT_LABEL,
  type PortalChatSubject,
} from "@/lib/portal-chat-subjects";

/** Campo de resposta dentro do chat interno com a Supervisão/Coordenação (assunto + anexo opcional). */
export function ChatComposer({
  patientId,
  guardianId,
  unreadCount = 0,
}: {
  patientId: string;
  guardianId: string | null;
  unreadCount?: number;
}) {
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState<PortalChatSubject | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentNotice, setSentNotice] = useState(false);
  const [pending, start] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const markedRef = useRef(false);

  useEffect(() => {
    if (unreadCount <= 0 || markedRef.current) return;
    markedRef.current = true;
    void markPortalMessagesRead(patientId);
  }, [patientId, unreadCount]);

  const canSend = !pending && (body.trim().length >= 3 || file !== null);

  return (
    <form
      className="mt-3 flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSend) return;
        setError(null);
        setSentNotice(false);
        const fd = new FormData();
        fd.set("body", body);
        if (subject) fd.set("subject", subject);
        if (file) fd.set("attachment", file);
        start(async () => {
          const r = await sendCoordinationMessageForm(patientId, guardianId, fd);
          if (r.success) {
            setBody("");
            setSubject(null);
            setFile(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
            setSentNotice(true);
          } else {
            setError(r.error ?? "Não foi possível enviar.");
          }
        });
      }}
    >
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Assunto da mensagem (opcional)">
        {PORTAL_CHAT_SUBJECTS.map((key) => {
          const active = subject === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setSubject(active ? null : key)}
              className={`btn btn-sm rounded-full text-xs ${active ? "btn-primary" : "btn-secondary"}`}
            >
              {PORTAL_CHAT_SUBJECT_LABEL[key]}
            </button>
          );
        })}
      </div>

      <textarea
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          setSentNotice(false);
        }}
        rows={2}
        maxLength={2000}
        placeholder="Escreva para a Supervisão / Coordenação"
        aria-label="Mensagem para a Supervisão"
        className="input"
      />

      {file && (
        <div
          className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
          style={{ borderColor: "var(--color-divider)", background: "var(--color-surface)" }}
        >
          <span className="truncate font-medium">{file.name}</span>
          <button
            type="button"
            aria-label="Remover anexo"
            className="btn btn-secondary p-1"
            onClick={() => {
              setFile(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <label className="btn btn-secondary inline-flex cursor-pointer items-center gap-1.5 text-xs">
          <Paperclip size={14} aria-hidden />
          Anexar foto ou PDF
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              if (selected && selected.size > MAX_CHAT_ATTACHMENT_BYTES) {
                setError("O anexo deve ter no máximo 10 MB.");
                e.target.value = "";
                return;
              }
              setError(null);
              setFile(selected);
            }}
          />
        </label>

        <button type="submit" disabled={!canSend} className="btn btn-primary">
          {pending ? "Enviando…" : "Enviar mensagem"}
        </button>
      </div>

      {sentNotice && (
        <p role="status" className="m-0 text-xs font-medium" style={{ color: "var(--color-teal-700)" }}>
          Mensagem enviada à Supervisão.
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm" style={{ color: "var(--color-status-negative-text)" }}>
          {error}
        </p>
      )}
    </form>
  );
}
