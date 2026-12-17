"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { PLAN_GOAL_STATUS_STYLE, BILLING_ITEM_STATUS_STYLE } from "@/lib/appointment-status-style";
import { fmtCurrency } from "@/lib/format";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import type { SessionNoteStructured } from "@/lib/session-note-fields";
import type { BehaviorCatalogItem } from "@/lib/behavior-catalog";
import type { AnamneseRecord } from "@/lib/anamnese-fields";
import type { NaturalisticVisitRecord } from "@/lib/playground/visit-records-pure";
import { AbaLearningCurveChart, type ProgramTrialSummary } from "./aba-learning-curve-chart";
import { ProtocolAssessmentDialog } from "./protocol-assessment-dialog";
import { SessionNoteStructuredView } from "./session-note-structured";
import { AnamneseRecordView } from "./anamnese-record-view";
import { NotifyMissingPtsButton } from "./notify-missing-pts-button";
import { useBackLayers } from "@/lib/use-back-handler";

const BASE_TABS = [
  { key: "visao", label: "Visão geral" },
  { key: "evolucao", label: "Evolução" },
  { key: "aba", label: "Coleta ABA & Tentativas" },
  { key: "plano", label: "Plano terapêutico" },
  { key: "documentos", label: "Documentos" },
] as const;

const AGENDA_TAB = { key: "agenda", label: "Agenda" } as const;
const FINANCEIRO_TAB = { key: "financeiro", label: "Financeiro" } as const;

const REPORTS_TAB = { key: "relatorios", label: "Relatórios Emitidos" } as const;

type TabKey =
  | (typeof BASE_TABS)[number]["key"]
  | typeof AGENDA_TAB.key
  | typeof FINANCEIRO_TAB.key
  | typeof REPORTS_TAB.key;

export type FrequencyDay = { id: string; colorVar: string; title: string };
export type GoalRow = {
  id: string;
  title: string;
  domain: string;
  criterion: string | null;
  status: string;
};
export type EvolutionNote = {
  id: string;
  date: string;
  version: number;
  therapistName: string;
  freeText: string | null;
  structured?: SessionNoteStructured | null;
  appointmentId?: string;
  href?: string;
  historyHref?: string;
};
export type BillingRow = {
  id: string;
  date: string;
  discipline: string;
  amount: number;
  status: string;
};
export type EmittedReportRow = {
  id: string;
  issuedAt: string;
  title: string;
  issuedByName: string;
  issuedByRole: string;
  documentId: string | null;
};
/** Relatório de avaliação emitido: cada versão é um marco na jornada da criança. */
export type ReportVersionRow = {
  id: string;
  version: number;
  issuedAt: string;
  issuedByName: string;
  issuedByRole: string;
  documentId: string | null;
};
export type PendingEvolution = { id: string; date: string; discipline: string };

const visitDate = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

export function PatientTabs({
  frequency,
  goals,
  planStatusLabel,
  guardianText,
  authorizationText,
  teamText,
  notes,
  anamneses = [],
  naturalistic = [],
  anamneseHref,
  pendingEvolutions,
  documentsContent,
  billing,
  emittedReports,
  reportVersions = [],
  abaPrograms,
  agendaContent,
  behaviorCatalog,
  goalDescriptionById,
  paddingClassName = "px-10",
  patientId,
  initialHasPendingPtsNotice = false,
}: {
  frequency: FrequencyDay[];
  goals: GoalRow[];
  planStatusLabel: string | null;
  guardianText: ReactNode;
  authorizationText: ReactNode;
  teamText: ReactNode;
  notes: EvolutionNote[];
  /** Registros de 1ª avaliação (anamnese) conduzidos pelo avaliador — exibidos na aba Evolução. */
  anamneses?: AnamneseRecord[];
  /** Avaliações em ambiente naturalístico, uma por visita — exibidas na aba Evolução. */
  naturalistic?: NaturalisticVisitRecord[];
  /** Link opcional para a ficha completa da anamnese / TCLE (ex.: /supervisao/pacientes/[id]/anamnese). */
  anamneseHref?: string;
  /** Sessões já realizadas deste terapeuta com este paciente que ainda não têm evolução — entrada direta pra gravar por voz. */
  pendingEvolutions?: PendingEvolution[];
  documentsContent: ReactNode;
  /** Ausente para papéis que não veem valores de convênio (PRD §4). */
  billing?: BillingRow[];
  /** Log de relatórios emitidos; só supervisão e gestão passam (ausente = sem aba). */
  emittedReports?: EmittedReportRow[];
  /** Relatórios de avaliação versionados (v1, v2...), da mais antiga para a mais nova. */
  reportVersions?: ReportVersionRow[];
  abaPrograms: ProgramTrialSummary[];
  agendaContent?: ReactNode;
  behaviorCatalog?: BehaviorCatalogItem[];
  goalDescriptionById?: Map<string, string>;
  paddingClassName?: string;
  patientId?: string;
  initialHasPendingPtsNotice?: boolean;
}) {
  const tabs = [
    ...BASE_TABS,
    ...(agendaContent ? [AGENDA_TAB] : []),
    ...(billing ? [FINANCEIRO_TAB] : []),
    ...(emittedReports ? [REPORTS_TAB] : []),
  ];
  const [tab, setTab] = useState<TabKey>("visao");
  const [selectedEntryKey, setSelectedEntryKey] = useState<string | null>(() =>
    notes[0] ? `note:${notes[0].id}` : anamneses[0] ? `anamnese:${anamneses[0].id}` : naturalistic[0] ? `visit:${naturalistic[0].key}` : null,
  );

  // Botão/gesto voltar do celular volta à aba inicial do prontuário antes de sair da página.
  useBackLayers([{ active: tab !== "visao", back: () => setTab("visao") }]);
  const [noteSearch, setNoteSearch] = useState("");

  const searchTerm = noteSearch.trim().toLowerCase();
  const filteredAnamneses = anamneses.filter(
    (a) =>
      !searchTerm ||
      a.dateLabel.toLowerCase().includes(searchTerm) ||
      a.evaluatorName.toLowerCase().includes(searchTerm) ||
      "1ª avaliação anamnese avaliacao".includes(searchTerm),
  );
  const filteredNotes = notes.filter(
    (n) =>
      !searchTerm ||
      n.date.toLowerCase().includes(searchTerm) ||
      n.therapistName.toLowerCase().includes(searchTerm),
  );

  const filteredVisits = naturalistic.filter(
    (v) =>
      !searchTerm ||
      visitDate(v.scheduledStart).includes(searchTerm) ||
      v.authors.some((a) => a.toLowerCase().includes(searchTerm)) ||
      "ambiente naturalistico naturalístico playground".includes(searchTerm),
  );
  const selectedVisit = selectedEntryKey?.startsWith("visit:")
    ? naturalistic.find((v) => `visit:${v.key}` === selectedEntryKey) ?? null
    : null;

  const selectedAnamnese = selectedEntryKey?.startsWith("anamnese:")
    ? anamneses.find((a) => `anamnese:${a.id}` === selectedEntryKey) ?? null
    : null;
  const selectedNote = selectedEntryKey?.startsWith("note:")
    ? notes.find((n) => `note:${n.id}` === selectedEntryKey) ?? null
    : null;

  const activeVisit = selectedVisit;
  const activeAnamnese = selectedAnamnese ?? (!selectedNote && !activeVisit && filteredNotes.length === 0 ? filteredAnamneses[0] ?? anamneses[0] ?? null : null);
  const activeNote = selectedNote ?? (!activeAnamnese && !activeVisit ? filteredNotes[0] ?? notes[0] ?? null : null);
  const hasAnyEvolution = anamneses.length > 0 || notes.length > 0 || naturalistic.length > 0 || reportVersions.length > 0;
  const totalFilteredCount = filteredAnamneses.length + filteredVisits.length + filteredNotes.length;

  return (
    <>
      <div className={`${paddingClassName} pt-4`}>
        <div className="seg w-fit flex-wrap">
          {tabs.map((t) => (
            <label key={t.key} className="seg-opt">
              <input
                type="radio"
                name="patient-tab"
                checked={tab === t.key}
                onChange={() => setTab(t.key)}
              />
              {t.label}
            </label>
          ))}
        </div>
      </div>

      <main className={`${paddingClassName} pb-16 pt-6`}>
        {tab === "visao" && (
          <section className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_340px]">
            <div className="flex flex-col gap-8">
              <div>
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                  Frequência · últimas {frequency.length} sessões
                </h6>
                {frequency.length > 0 ? (
                  <div className="flex gap-[3px]">
                    {frequency.map((f) => (
                      <span
                        key={f.id}
                        title={f.title}
                        style={{ flex: 1, height: 24, borderRadius: 2, background: f.colorVar }}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-faint">Nenhuma sessão registrada ainda.</p>
                )}
              </div>
              <div>
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                  Plano ativo {planStatusLabel ? `· ${planStatusLabel}` : ""}
                </h6>
                <div className="flex flex-col">
                  {goals.length > 0 ? (
                    goals.map((g) => {
                      const style = PLAN_GOAL_STATUS_STYLE[g.status] ?? {
                        label: g.status,
                        tagClass: "st-cancelada",
                      };
                      return (
                        <div
                          key={g.id}
                          className="grid grid-cols-[1fr_auto] items-center gap-4 border-b py-3 text-sm"
                          style={{ borderColor: "color-mix(in srgb, var(--color-text) 8%, transparent)" }}
                        >
                          <span>{g.title}</span>
                          <span className={`tag-status ${style.tagClass}`}>{style.label}</span>
                        </div>
                      );
                    })
                  ) : (
                    <div>
                      <p className="text-sm text-ink-faint">Sem plano terapêutico aprovado ainda.</p>
                      <NotifyMissingPtsButton patientId={patientId} initialHasNotice={initialHasPendingPtsNotice} />
                    </div>
                  )}
                </div>
              </div>
            </div>
            <aside className="flex flex-col gap-6">
              <div>
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                  Responsável
                </h6>
                <div className="text-sm">{guardianText}</div>
              </div>
              <div>
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                  Autorização vigente
                </h6>
                <div className="text-sm">{authorizationText}</div>
              </div>
              <div>
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3">
                  Equipe
                </h6>
                <div className="text-sm">{teamText}</div>
              </div>
            </aside>
          </section>
        )}

        {tab === "evolucao" && (
          <section className="w-full">
            {pendingEvolutions && pendingEvolutions.length > 0 && (
              <div
                className="mb-6 rounded-xl border p-4 shadow-xs"
                style={{ borderColor: "var(--status-agendada)", background: "var(--status-agendada-bg)" }}
              >
                <div className="flex items-center justify-between">
                  <h6 style={{ color: "var(--color-accent-2-600)" }} className="font-semibold text-sm">
                    ⚡ {pendingEvolutions.length} {pendingEvolutions.length === 1 ? "sessão aguardando" : "sessões aguardando"} evolução
                  </h6>
                </div>
                <p className="mb-3 text-[13px] text-ink-soft">
                  Grave um relato curto por voz (~30s) e a IA pré-preenche presença, comportamentos e orientações.
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {pendingEvolutions.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-paper-line bg-paper p-3 text-sm shadow-2xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink">{p.date}</p>
                        <p className="truncate text-xs text-ink-faint">{p.discipline}</p>
                      </div>
                      <Link href={`/terapeuta/evolucao/${p.id}`} className="btn btn-gold shrink-0 px-3 py-1.5 text-xs">
                        🎤 Registrar
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {reportVersions.length > 0 && (
              <div className="mb-6 rounded-xl border border-paper-line p-4">
                <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3 text-sm font-semibold">
                  Relatórios de avaliação
                </h6>
                <ol className="flex flex-col gap-2">
                  {reportVersions.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-paper p-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">Versão {r.version}</p>
                        <p className="text-xs text-ink-faint">
                          {r.issuedAt} · {r.issuedByName} ({ROLE_LABEL[r.issuedByRole as Role] ?? r.issuedByRole})
                        </p>
                      </div>
                      {r.documentId && (
                        <a className="btn btn-secondary px-3 py-1.5 text-xs no-underline" href={`/api/arquivos/documento/${r.documentId}`} target="_blank" rel="noreferrer">
                          Abrir PDF
                        </a>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {hasAnyEvolution ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="flex flex-col gap-3 lg:col-span-4 xl:col-span-4">
                  <div className="flex items-center justify-between border-b border-paper-line pb-2">
                    <div>
                      <h6 style={{ color: "var(--color-accent-2-600)" }} className="font-semibold text-sm">
                        Histórico ({totalFilteredCount})
                      </h6>
                      <span className="text-[11px] text-ink-faint">
                        {anamneses.length > 0 ? "1ª avaliação (anamnese) e evoluções assinadas" : "Append-only · assinado"}
                      </span>
                    </div>
                  </div>

                  {anamneses.length + naturalistic.length + notes.length > 3 && (
                    <input
                      type="text"
                      placeholder="Filtrar por data, avaliador ou terapeuta..."
                      value={noteSearch}
                      onChange={(e) => setNoteSearch(e.target.value)}
                      className="input"
                    />
                  )}

                  <div className="flex max-h-[650px] flex-col gap-2 overflow-y-auto pr-1">
                    {filteredAnamneses.map((a) => {
                      const isSelected = activeAnamnese?.id === a.id;
                      return (
                        <button
                          type="button"
                          key={`anamnese-${a.id}`}
                          onClick={() => setSelectedEntryKey(`anamnese:${a.id}`)}
                          className={`flex flex-col gap-1 rounded-lg border p-3 text-left transition-all ${
                            isSelected
                              ? "border-accent-1 bg-accent-1/10 shadow-xs ring-1 ring-accent-1"
                              : "border-paper-line bg-paper hover:border-paper-line-strong hover:bg-paper-surface"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-ink">{a.dateLabel}</span>
                            <span className="rounded-full bg-status-positive-soft px-2 py-0.5 text-[10px] font-semibold text-status-positive-text">
                              1ª Avaliação · Anamnese
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-ink-soft">
                            <span className="truncate">Avaliador: {a.evaluatorName}</span>
                            {isSelected && <span className="text-[11px] font-bold text-accent-1">Selecionado →</span>}
                          </div>
                        </button>
                      );
                    })}

                    {filteredVisits.map((v) => {
                      const isSelected = activeVisit?.key === v.key;
                      return (
                        <button
                          type="button"
                          key={`visit-${v.key}`}
                          onClick={() => setSelectedEntryKey(`visit:${v.key}`)}
                          className={`flex flex-col gap-1 rounded-lg border p-3 text-left transition-all ${
                            isSelected
                              ? "border-accent-1 bg-accent-1/10 shadow-xs ring-1 ring-accent-1"
                              : "border-paper-line bg-paper hover:border-paper-line-strong hover:bg-paper-surface"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-ink">{visitDate(v.scheduledStart)}</span>
                            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                              Ambiente naturalístico · Visita {v.visitNo}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-ink-soft">
                            <span className="truncate">{v.authors.join(", ") || "Equipe de avaliação"}</span>
                            {isSelected && <span className="text-[11px] font-bold text-accent-1">Selecionado →</span>}
                          </div>
                        </button>
                      );
                    })}

                    {filteredNotes.map((n) => {
                      const isSelected = activeNote?.id === n.id;
                      return (
                        <button
                          type="button"
                          key={n.id}
                          onClick={() => setSelectedEntryKey(`note:${n.id}`)}
                          className={`flex flex-col gap-1 rounded-lg border p-3 text-left transition-all ${
                            isSelected
                              ? "border-accent-1 bg-accent-1/10 shadow-xs ring-1 ring-accent-1"
                              : "border-paper-line bg-paper hover:border-paper-line-strong hover:bg-paper-surface"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-ink">{n.date}</span>
                            <span className="rounded-full bg-paper-surface px-2 py-0.5 text-[10px] font-semibold text-ink-faint">
                              v{n.version}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-ink-soft">
                            <span className="truncate">{n.therapistName}</span>
                            {isSelected && <span className="text-[11px] font-bold text-accent-1">Selecionado →</span>}
                          </div>
                        </button>
                      );
                    })}

                    {totalFilteredCount === 0 && (
                      <p className="py-4 text-center text-xs text-ink-faint">
                        Nenhum registro encontrado para &ldquo;{noteSearch}&rdquo;.
                      </p>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-8 xl:col-span-8">
                  {activeVisit ? (
                    <div className="sticky top-6 rounded-xl border border-paper-line-strong bg-paper p-6 shadow-xs">
                      <div className="mb-4 border-b border-paper-line pb-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-lg font-bold text-ink">{visitDate(activeVisit.scheduledStart)}</h4>
                          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                            Ambiente naturalístico · Visita {activeVisit.visitNo} de {activeVisit.totalVisits}
                          </span>
                        </div>
                        <p className="text-xs text-ink-soft">
                          {activeVisit.locationName} · {activeVisit.authors.join(", ")}
                        </p>
                      </div>
                      {activeVisit.groups.length === 0 && (
                        <p className="text-sm text-ink-faint">Nenhum item pontuado nesta visita.</p>
                      )}
                      <div className="flex flex-col gap-3">
                        {activeVisit.groups.map((g) => (
                          <details key={g.domain} open className="rounded-lg border border-paper-line">
                            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
                              {g.domain} <span className="font-normal text-ink-faint">({g.items.length} itens)</span>
                            </summary>
                            <ul className="m-0 list-none divide-y divide-paper-line p-0">
                              {g.items.map((i) => (
                                <li key={i.code} className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-2 text-sm">
                                  <div>
                                    <div>{i.description}</div>
                                    <div className="text-xs text-ink-faint">
                                      {i.authorName}
                                      {i.authorSpecialty ? ` (${i.authorSpecialty})` : ""}
                                    </div>
                                  </div>
                                  <span className="self-start font-semibold">{i.scoreLabel}</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ))}
                      </div>
                      {activeVisit.evolutions.length > 0 && (
                        <ul className="mt-4 flex list-none flex-col gap-2 p-0">
                          {activeVisit.evolutions.map((e, idx) => (
                            <li key={idx} className="rounded-lg border border-paper-line p-3 text-sm">
                              <div className="mb-1 text-xs text-ink-faint">
                                {e.authorName}
                                {e.authorSpecialty ? ` (${e.authorSpecialty})` : ""}
                              </div>
                              {e.text}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : activeAnamnese ? (
                    <div className="sticky top-6 rounded-xl border border-paper-line-strong bg-paper p-6 shadow-xs">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-paper-line pb-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-lg font-bold text-ink">{activeAnamnese.dateLabel}</h4>
                            <span className="rounded-full bg-status-positive-soft px-2.5 py-0.5 text-xs font-semibold text-status-positive-text">
                              1ª Avaliação · Anamnese
                            </span>
                          </div>
                          <p className="text-xs text-ink-soft">
                            Avaliador responsável:{" "}
                            <span className="font-semibold text-ink">{activeAnamnese.evaluatorName}</span>
                          </p>
                        </div>
                        {anamneseHref && (
                          <Link href={anamneseHref} className="text-xs text-chart hover:underline">
                            Abrir ficha completa / TCLE
                          </Link>
                        )}
                      </div>

                      <AnamneseRecordView record={activeAnamnese} />
                    </div>
                  ) : activeNote ? (
                    <div className="sticky top-6 rounded-xl border border-paper-line-strong bg-paper p-6 shadow-xs">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-paper-line pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-lg font-bold text-ink">{activeNote.date}</h4>
                            <span className="rounded-full bg-accent-1/20 px-2.5 py-0.5 text-xs font-semibold text-accent-1-text">
                              v{activeNote.version}
                            </span>
                          </div>
                          <p className="text-xs text-ink-soft">
                            Profissional responsável: <span className="font-semibold text-ink">{activeNote.therapistName}</span>
                          </p>
                        </div>
                        {activeNote.historyHref && (
                          <Link href={activeNote.historyHref} className="text-xs text-chart hover:underline">
                            Ver histórico completo
                          </Link>
                        )}
                      </div>

                      {behaviorCatalog ? (
                        <SessionNoteStructuredView
                          structured={activeNote.structured ?? null}
                          freeText={activeNote.freeText}
                          behaviorCatalog={behaviorCatalog}
                          goalDescriptionById={goalDescriptionById}
                          version={activeNote.version}
                          historyHref={activeNote.historyHref}
                        />
                      ) : (
                        <div className="rounded-lg bg-paper-surface p-4 text-sm italic text-ink-soft">
                          {activeNote.freeText ? `“${activeNote.freeText}”` : "Sem texto livre nesta versão."}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-paper-line p-6 text-sm text-ink-faint">
                      Selecione um registro no painel ao lado para visualizar.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm text-ink-faint">Nenhuma evolução ou anamnese registrada ainda.</p>
                {anamneseHref && (
                  <Link href={anamneseHref} className="btn btn-secondary text-xs no-underline">
                    Registrar 1ª avaliação (anamnese)
                  </Link>
                )}
              </div>
            )}
          </section>
        )}

        {tab === "plano" && (
          <section className="max-w-[900px]">
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-5">
              Plano terapêutico {planStatusLabel ? `· ${planStatusLabel}` : ""}
            </h6>
            <div className="flex flex-col">
              {goals.length > 0 ? (
                goals.map((g) => {
                  const style = PLAN_GOAL_STATUS_STYLE[g.status] ?? {
                    label: g.status,
                    tagClass: "st-cancelada",
                  };
                  return (
                    <div
                      key={g.id}
                      className="border-b py-4.5"
                      style={{ borderColor: "color-mix(in srgb, var(--color-text) 8%, transparent)" }}
                    >
                      <div className="flex items-baseline justify-between">
                        <span className="text-[15px] font-semibold">{g.title}</span>
                        <span className={`tag-status ${style.tagClass}`}>{style.label}</span>
                      </div>
                      <div className="mt-1 text-[13px] text-ink-soft">
                        {g.domain}
                        {g.criterion ? ` · critério: ${g.criterion}` : ""}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div>
                  <p className="text-sm text-ink-faint">Sem plano terapêutico aprovado ainda.</p>
                  <NotifyMissingPtsButton patientId={patientId} initialHasNotice={initialHasPendingPtsNotice} />
                </div>
              )}
            </div>
          </section>
        )}

        {tab === "aba" && (
          <section className="max-w-[950px] space-y-6">
            <div className="flex justify-end">
              <ProtocolAssessmentDialog />
            </div>
            <AbaLearningCurveChart programsData={abaPrograms} />
          </section>
        )}

        {tab === "documentos" && <section className="max-w-[800px]">{documentsContent}</section>}

        {tab === "agenda" && <section className="max-w-[800px]">{agendaContent}</section>}

        {tab === "financeiro" && billing && (
          <section className="max-w-[900px] overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Sessão</th>
                  <th>Valor</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {billing.length > 0 ? (
                  billing.map((b) => {
                    const style = BILLING_ITEM_STATUS_STYLE[b.status] ?? {
                      label: b.status,
                      tagClass: "st-cancelada",
                    };
                    return (
                      <tr key={b.id}>
                        <td>{b.date}</td>
                        <td>{b.discipline}</td>
                        <td>{fmtCurrency(b.amount)}</td>
                        <td>
                          <span className={`tag-status ${style.tagClass}`}>{style.label}</span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="text-ink-faint">
                      Nenhum lançamento ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}

        {tab === "relatorios" && emittedReports && (
          <section className="max-w-[900px] overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Relatório</th>
                  <th>Emitido por</th>
                  <th>Função</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {emittedReports.length > 0 ? (
                  emittedReports.map((r) => (
                    <tr key={r.id}>
                      <td>{r.issuedAt}</td>
                      <td>{r.title}</td>
                      <td>{r.issuedByName}</td>
                      <td>{ROLE_LABEL[r.issuedByRole as Role] ?? r.issuedByRole}</td>
                      <td>
                        {r.documentId && (
                          <a className="btn btn-secondary px-3 py-1.5 text-xs no-underline" href={`/api/arquivos/documento/${r.documentId}`} target="_blank" rel="noreferrer">
                            Abrir PDF
                          </a>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="text-ink-faint">
                      Nenhum relatório emitido ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </>
  );
}
