"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { getDocumentUrl, uploadDocument } from "@/app/recepcao/pacientes/[id]/documents-actions";
import { deleteMistakenDocument, listPatientDocuments, type PatientDocumentRow } from "./actions";

/** As categorias que importam para a autorização vêm primeiro; o resto continua na ficha do paciente. */
const UPLOAD_CATEGORIES = [
  { value: "laudo", label: "Laudo" },
  { value: "pedido_medico", label: "Pedido médico" },
  { value: "carteirinha", label: "Carteirinha" },
  { value: "autorizacao", label: "Autorização (guia)" },
  { value: "outro", label: "Outro" },
] as const;

const SHOWN = 5;

function fmt(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/**
 * Documentos do paciente no painel de Autorizações: ver, abrir e enviar novo (laudo, pedido médico,
 * carteirinha…), sem sair para a ficha. Carrega só quando o paciente é aberto.
 */
export function PatientDocuments({ patientId, today }: { patientId: string; today: string }) {
  const [docs, setDocs] = useState<PatientDocumentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<string>("laudo");
  const [validUntil, setValidUntil] = useState("");
  // Arquivos escolhidos (pode ser mais de um): ficam no estado, não no campo nativo.
  const [picked, setPicked] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  // Exclusão em dois passos na própria linha (sem caixa do navegador).
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await listPatientDocuments(patientId);
    if (res.success) {
      setDocs(res.documents);
      setError(null);
    } else setError(res.error);
  }, [patientId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca ao abrir o paciente (server action)
    void load();
  }, [load]);

  const open = async (id: string) => {
    setOpeningId(id);
    const res = await getDocumentUrl(id);
    setOpeningId(null);
    if (res.success) window.open(res.url, "_blank", "noopener");
    else setError(res.error);
  };

  const remove = async (id: string) => {
    setDeletingId(id);
    setError(null);
    const res = await deleteMistakenDocument(id);
    setDeletingId(null);
    setConfirmId(null);
    if (!res.success) return setError(res.error);
    setDocs((list) => (list ?? []).filter((d) => d.id !== id));
  };

  const choose = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    // Copia antes de limpar o campo: a FileList esvazia junto com ele.
    const chosen = Array.from(files);
    // Soma aos já escolhidos (dá para escolher em vezes), sem repetir o mesmo arquivo.
    setPicked((prev) => [...prev, ...chosen.filter((f) => !prev.some((p) => p.name === f.name && p.size === f.size))]);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const close = () => {
    setUploading(false);
    setPicked([]);
    setValidUntil("");
    setProgress(null);
  };

  const send = () => {
    if (picked.length === 0) return setError("Escolha ao menos um arquivo em “Escolher arquivos”.");
    setError(null);
    startTransition(async () => {
      const failed: string[] = [];
      for (const [i, file] of picked.entries()) {
        setProgress(picked.length > 1 ? `Enviando ${i + 1} de ${picked.length}…` : "Enviando…");
        const fd = new FormData();
        fd.append("file", file);
        fd.append("category", category);
        if (validUntil) fd.append("valid_until", validUntil);
        const res = await uploadDocument(patientId, fd);
        if (!res.success) failed.push(`${file.name}: ${res.error}`);
      }
      setProgress(null);
      await load();
      if (failed.length > 0) {
        // Os que falharam continuam escolhidos para tentar de novo.
        setPicked((prev) => prev.filter((f) => failed.some((msg) => msg.startsWith(`${f.name}:`))));
        return setError(`Não foi enviado: ${failed.join(" · ")}`);
      }
      close();
    });
  };

  const list = docs ?? [];
  const visible = showAll ? list : list.slice(0, SHOWN);

  return (
    <section aria-label="Documentos do paciente" className="mt-2 border-t border-paper-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-base font-extrabold text-ink">Documentos{docs ? ` (${list.length})` : ""}</h3>
        {!uploading && (
          <button type="button" onClick={() => setUploading(true)} className="btn btn-secondary">
            Enviar documento
          </button>
        )}
      </div>

      {uploading && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-paper-line-strong bg-paper p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Tipo
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input">
                {UPLOAD_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Válido até (opcional)
              <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="input" />
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink">Arquivos (PDF ou foto; pode escolher vários)</span>
            {/* Rótulo com o campo dentro: o clique abre o seletor do sistema sem depender de JavaScript. */}
            <label className={`btn btn-secondary w-fit cursor-pointer ${isPending ? "pointer-events-none opacity-50" : ""}`}>
              Escolher arquivos
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*"
                className="sr-only"
                disabled={isPending}
                onChange={(e) => choose(e.target.files)}
              />
            </label>
            {picked.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {picked.map((f) => (
                  <li key={`${f.name}-${f.size}`} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5 text-sm text-ink">
                    <span className="min-w-0 truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setPicked((prev) => prev.filter((p) => p !== f))}
                      disabled={isPending}
                      aria-label={`Tirar ${f.name}`}
                      className="min-h-9 px-2 text-sm font-bold text-ink-soft hover:text-ink"
                    >
                      Tirar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={send} disabled={isPending || picked.length === 0} className="btn btn-primary">
              {isPending ? (progress ?? "Enviando…") : picked.length > 1 ? `Enviar ${picked.length} arquivos` : "Enviar"}
            </button>
            <button type="button" onClick={close} disabled={isPending} className="btn btn-secondary">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="m-0 mt-3 text-sm font-semibold text-status-negative-text">
          {error}
        </p>
      )}

      {docs === null && !error ? (
        <div role="status" aria-label="Carregando documentos" className="mt-3 flex flex-col gap-2">
          <div className="skeleton-shimmer h-10 rounded-lg" />
          <div className="skeleton-shimmer h-10 rounded-lg" />
        </div>
      ) : list.length === 0 ? (
        <p className="m-0 mt-3 text-sm text-ink-soft">Nenhum documento ainda. Envie o laudo para o robô poder anexar.</p>
      ) : (
        <ul className="m-0 mt-2 flex list-none flex-col p-0">
          {visible.map((d) => {
            const expired = d.validUntil !== null && d.validUntil < today;
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-paper-line py-2.5 last:border-b-0">
                <div className="min-w-0">
                  <p className="m-0 truncate text-[15px] font-bold text-ink">
                    {d.label} <span className="font-normal text-ink-soft">· {d.name}</span>
                  </p>
                  <p className={`m-0 text-sm ${expired ? "font-semibold text-status-negative-text" : "text-ink-soft"}`}>
                    Enviado em {fmt(d.uploadedAt)}
                    {d.validUntil ? ` · ${expired ? "venceu" : "vale até"} ${fmt(d.validUntil)}` : ""}
                  </p>
                </div>
                {confirmId === d.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">Excluir este documento?</span>
                    <button type="button" onClick={() => remove(d.id)} disabled={deletingId === d.id} className="btn btn-secondary">
                      {deletingId === d.id ? "Excluindo…" : "Sim, excluir"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      disabled={deletingId === d.id}
                      className="min-h-11 rounded-lg px-3 text-sm font-bold text-ink underline-offset-2 hover:underline"
                    >
                      Voltar
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => open(d.id)}
                      disabled={openingId === d.id}
                      className="min-h-11 rounded-lg px-3 text-sm font-bold text-ink underline-offset-2 hover:underline"
                    >
                      {openingId === d.id ? "Abrindo…" : "Abrir"}
                    </button>
                    {d.deletable && (
                      <button
                        type="button"
                        onClick={() => setConfirmId(d.id)}
                        className="min-h-11 rounded-lg px-3 text-sm font-bold text-status-negative-text underline-offset-2 hover:underline"
                      >
                        Excluir
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {list.length > SHOWN && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm font-bold text-ink underline-offset-2 hover:underline">
          {showAll ? "Mostrar menos" : `Ver todos (${list.length})`}
        </button>
      )}
    </section>
  );
}
