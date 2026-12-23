"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { KpiCard } from "@/components/kpi-card";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL } from "@/lib/document-categories";
import { prepareFormDataFile } from "@/lib/compress-image";
import { computeVariation } from "@/lib/kpi-variation";
import type { FamilyDocumentItem, FamilyPhotoItem, MuralKpis } from "@/lib/mural-supervisao-pure";
import type { MuralPatientOption } from "@/lib/mural-supervisao-data";
import { sendDocumentToFamily, setFamilyDocumentReviewed } from "./actions";

type DocFilter = "pendentes" | "conferidos" | "todos";

const SENDABLE_CATEGORIES = DOCUMENT_CATEGORIES.filter((c) => c.value !== "familia_envio");

const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: CLINIC_TIMEZONE,
});

const DATE_ONLY = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: CLINIC_TIMEZONE,
});

function patientChartHref(module: "gestor" | "supervisao", patientId: string): string {
  return module === "gestor"
    ? `/gestor/pacientes/${patientId}/terapeutica`
    : `/supervisao/prontuario-unificado?p=${patientId}`;
}

type Props = {
  module: "gestor" | "supervisao";
  receivedDocs: FamilyDocumentItem[];
  sentDocs: FamilyDocumentItem[];
  photos: FamilyPhotoItem[];
  patients: MuralPatientOption[];
  kpis: MuralKpis;
};

export function MuralEnviosTab({ module, receivedDocs, sentDocs, photos, patients, kpis }: Props) {
  const [isPending, startTransition] = useTransition();
  const [showSendForm, setShowSendForm] = useState(false);
  const [reviewedOverride, setReviewedOverride] = useState<Record<string, boolean>>({});
  const [docFilter, setDocFilter] = useState<DocFilter>(kpis.docsPendingReviewCount > 0 ? "pendentes" : "todos");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isReviewed = (doc: FamilyDocumentItem) => reviewedOverride[doc.id] ?? doc.reviewedAt !== null;

  const pendingCount = receivedDocs.filter((d) => !isReviewed(d)).length;
  const reviewedCount = receivedDocs.length - pendingCount;
  const visibleReceivedDocs = receivedDocs.filter((d) =>
    docFilter === "todos" ? true : docFilter === "pendentes" ? !isReviewed(d) : isReviewed(d),
  );

  function toggleReviewed(doc: FamilyDocumentItem) {
    const current = isReviewed(doc);
    const next = !current;
    setReviewedOverride((o) => ({ ...o, [doc.id]: next }));
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const r = await setFamilyDocumentReviewed(doc.id, next);
      if (!r.success) {
        setReviewedOverride((o) => ({ ...o, [doc.id]: current }));
        setError(r.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-ink-muted">
          Envie documentos diretamente ao Portal da Família e acompanhe arquivos e fotos enviados pelos responsáveis.
        </p>
        <button
          type="button"
          className="btn btn-primary min-h-[44px]"
          onClick={() => {
            setError(null);
            setNotice(null);
            setShowSendForm((v) => !v);
          }}
        >
          {showSendForm ? "Fechar envio" : "Enviar documento ao responsável"}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-status-negative-soft px-3 py-2 text-sm text-status-negative-text">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-status-positive-soft px-3 py-2 text-sm text-status-positive-text">
          {notice}
        </p>
      )}

      {showSendForm && (
        <SendDocumentForm
          patients={patients}
          onCancel={() => setShowSendForm(false)}
          onSuccess={(msg) => {
            setShowSendForm(false);
            setNotice(msg);
          }}
          onError={(msg) => setError(msg)}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          variant="plain"
          size="md"
          label="Documentos recebidos no mês"
          value={kpis.docsReceivedMonth}
          caption={`${pendingCount} aguardando conferência`}
          comparison={computeVariation(kpis.docsReceivedMonth, kpis.docsReceivedPrevMonth, {
            reference: "mês anterior",
          })}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Documentos enviados no mês"
          value={kpis.docsSentMonth}
          caption="liberados no Portal da Família"
          comparison={computeVariation(kpis.docsSentMonth, kpis.docsSentPrevMonth, {
            reference: "mês anterior",
          })}
        />
        <KpiCard
          variant="plain"
          size="md"
          label="Cobertura de fotos no mural"
          value={`${kpis.photoCoveragePct}%`}
          caption={`${kpis.photosCount} de ${kpis.activePatientsCount} pacientes ativos`}
          comparison={computeVariation(kpis.photoCoveragePct, 100, {
            reference: "meta de 100%",
            mode: "abs",
            unit: " p.p.",
          })}
        />
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="docs-recebidos-titulo">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="docs-recebidos-titulo" className="m-0 text-base font-bold text-ink">
              Documentos recebidos das famílias
            </h2>
            <p className="m-0 mt-0.5 text-xs text-ink-muted">
              Documentos enviados pelas famílias entram automaticamente na seção Documentos do prontuário.
            </p>
          </div>
          <div role="group" aria-label="Filtrar documentos recebidos" className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "pendentes", label: `Aguardando conferência (${pendingCount})` },
                { key: "conferidos", label: `Conferidos (${reviewedCount})` },
                { key: "todos", label: `Todos (${receivedDocs.length})` },
              ] as const
            ).map((pill) => {
              const active = docFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDocFilter(pill.key)}
                  className={`btn btn-sm min-h-[44px] rounded-full ${active ? "btn-primary" : "btn-secondary"}`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {receivedDocs.length === 0 ? (
          <div className="rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink-muted">
            Nenhum documento enviado pelas famílias ainda.
          </div>
        ) : visibleReceivedDocs.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink-muted">
            <span>Nenhum documento neste filtro.</span>
            <button type="button" className="btn btn-sm btn-secondary min-h-[44px]" onClick={() => setDocFilter("todos")}>
              Ver todos os documentos
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {visibleReceivedDocs.map((doc) => {
              const reviewed = isReviewed(doc);
              return (
                <li key={doc.id} className="card flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-ink">{doc.patientName}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          reviewed
                            ? "bg-status-positive-soft text-status-positive-text"
                            : "bg-status-pending-soft text-status-pending-text"
                        }`}
                      >
                        {reviewed ? "Conferido" : "Aguardando conferência"}
                      </span>
                    </div>
                    <span className="text-xs text-ink-muted">{DATE_TIME.format(new Date(doc.uploadedAt))}</span>
                  </div>

                  <p className="m-0 text-sm text-ink">
                    {doc.note || doc.originalName || "Documento enviado pelo responsável"}
                  </p>

                  {reviewed && doc.reviewedByName && (
                    <p className="m-0 text-xs text-ink-muted">Conferido por {doc.reviewedByName}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => toggleReviewed(doc)}
                      className={`btn btn-sm min-h-[44px] ${reviewed ? "btn-ghost" : "btn-secondary"}`}
                    >
                      {reviewed ? "Desfazer conferência" : "Marcar como conferido"}
                    </button>
                    <a
                      href={`/api/arquivos/documento/${doc.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm btn-secondary min-h-[44px]"
                    >
                      Abrir arquivo
                    </a>
                    <Link
                      href={patientChartHref(module, doc.patientId)}
                      className="btn btn-sm btn-ghost min-h-[44px]"
                    >
                      Ver no prontuário
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="docs-enviados-titulo">
        <h2 id="docs-enviados-titulo" className="m-0 text-base font-bold text-ink">
          Documentos enviados pela clínica às famílias
        </h2>
        {sentDocs.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink-muted">
            <span>Nenhum documento enviado às famílias ainda.</span>
            <button type="button" className="btn btn-sm btn-secondary min-h-[44px]" onClick={() => setShowSendForm(true)}>
              Enviar primeiro documento
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {sentDocs.map((doc) => (
              <li key={doc.id} className="card flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink">{doc.patientName}</span>
                    <span className="rounded-full bg-status-active-soft px-2.5 py-0.5 text-xs font-semibold text-status-active-text">
                      {DOCUMENT_CATEGORY_LABEL[doc.category] ?? doc.category}
                    </span>
                  </div>
                  <span className="text-xs text-ink-muted">{DATE_TIME.format(new Date(doc.uploadedAt))}</span>
                </div>

                {(doc.note || doc.originalName) && (
                  <p className="m-0 text-sm text-ink">{doc.note || doc.originalName}</p>
                )}

                {doc.uploadedByName && (
                  <p className="m-0 text-xs text-ink-muted">Enviado por {doc.uploadedByName}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={`/api/arquivos/documento/${doc.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-secondary min-h-[44px]"
                  >
                    Abrir arquivo
                  </a>
                  <Link
                    href={patientChartHref(module, doc.patientId)}
                    className="btn btn-sm btn-ghost min-h-[44px]"
                  >
                    Ver no prontuário
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="fotos-mural-titulo">
        <h2 id="fotos-mural-titulo" className="m-0 text-base font-bold text-ink">
          Fotos recebidas para o mural ({photos.length})
        </h2>
        {photos.length === 0 ? (
          <div className="rounded-lg border border-neutral-200 bg-white p-5 text-sm text-ink-muted">
            Nenhuma foto enviada pelas famílias ainda. Assim que os responsáveis enviarem pelo portal, elas aparecem aqui para impressão.
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {photos.map((photo) => (
              <li
                key={photo.patientId}
                className="flex flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white"
              >
                <div className="aspect-square w-full bg-surface-subtle">
                  <img
                    src={`/api/arquivos/foto-paciente/${photo.patientId}`}
                    alt={`Foto de ${photo.patientName}`}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-1 p-3">
                  <span className="line-clamp-2 text-sm font-semibold text-ink">{photo.patientName}</span>
                  <span className="text-xs text-ink-muted">
                    {photo.photoUpdatedAt ? DATE_ONLY.format(new Date(photo.photoUpdatedAt)) : "Data indisponível"}
                  </span>
                  <a
                    href={`/api/arquivos/foto-paciente/${photo.patientId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-secondary mt-auto min-h-[44px] w-full justify-center"
                  >
                    Abrir foto
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SendDocumentForm({
  patients,
  onCancel,
  onSuccess,
  onError,
}: {
  patients: MuralPatientOption[];
  onCancel: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) => p.fullName.toLowerCase().includes(q));
  }, [patients, search]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      onError("Selecione um arquivo (PDF ou imagem) para enviar ao responsável.");
      return;
    }
    if (!formData.get("patient_id")) {
      onError("Selecione o paciente que vai receber o documento.");
      return;
    }
    startTransition(async () => {
      await prepareFormDataFile(formData, "file", "documento");
      const result = await sendDocumentToFamily(formData);
      if (!result.success) {
        onError(result.error);
        return;
      }
      formRef.current?.reset();
      setSelectedFileName(null);
      setSelectedPatientId("");
      setSearch("");
      onSuccess(result.message ?? "Documento enviado ao responsável e registrado no prontuário.");
    });
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-base font-bold text-ink">Enviar documento ao responsável</h3>
        <span className="text-xs text-ink-muted">Fica disponível no Portal da Família e no prontuário</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Filtrar paciente pelo nome
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Digite o nome da criança..."
            className="input min-h-[44px]"
            disabled={isPending}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Paciente *
          <select
            name="patient_id"
            required
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className="input min-h-[44px]"
            disabled={isPending}
          >
            <option value="">
              {filteredPatients.length === 0 ? "Nenhum paciente encontrado" : "Selecione o paciente"}
            </option>
            {filteredPatients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Tipo de documento *
          <select
            name="category"
            required
            defaultValue="compartilhamento_familia"
            className="input min-h-[44px]"
            disabled={isPending}
          >
            {SENDABLE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-ink-muted">
            Use para declarações, PTS, relatórios, laudos, termos ou manuais.
          </span>
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Validade (opcional)
          <input type="date" name="valid_until" className="input min-h-[44px]" disabled={isPending} />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
        Descrição para o responsável
        <input
          type="text"
          name="note"
          maxLength={200}
          placeholder="Ex.: Declaração de comparecimento, PTS atualizado"
          className="input min-h-[44px]"
          disabled={isPending}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
        Arquivo (PDF ou imagem) *
        <input
          type="file"
          name="file"
          required
          accept="image/*,application/pdf"
          disabled={isPending}
          onChange={(e) => setSelectedFileName(e.target.files?.[0]?.name ?? null)}
          className="input min-h-[44px] py-2 text-sm"
        />
        {selectedFileName && <span className="text-xs font-normal text-ink-muted">Selecionado: {selectedFileName}</span>}
      </label>

      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={isPending}>
          {isPending ? "Enviando..." : "Enviar ao responsável"}
        </button>
        <button type="button" className="btn btn-secondary min-h-[44px]" disabled={isPending} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
