"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitProtocolAssessment } from "@/lib/protocol-assessment-actions";
import type { DomainTrend, ProtocolScale, ProtocolTabData } from "@/lib/protocol-assessments";
import { PROTOCOL_LABEL } from "@/lib/protocol-catalog";
import { MEUS_PROGRESSOS_TEACHING_TIPS, type SubareaTeachingGuide } from "@/lib/protocol-templates/meus_progressos_tips";
import { MEUS_PROGRESSOS_AUTHORS } from "@/lib/protocol-templates/meus_progressos";
import type { ReinforcerAssessmentRecord } from "@/lib/reinforcer-assessments";
import { ReinforcerAssessmentPanel } from "@/components/reinforcer-assessment-panel";

function scoreValues(scale: ProtocolScale): number[] {
  return Object.keys(scale.labels)
    .map(Number)
    .sort((a, b) => a - b);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR");
}

function DomainTrendChart({ trend }: { trend: DomainTrend }) {
  const width = 240;
  const height = 56;
  const padding = 4;
  const { points } = trend;

  const coords = points.map((p, i) => {
    const x = points.length === 1 ? width / 2 : padding + (i / (points.length - 1)) * (width - padding * 2);
    const y = height - padding - (p.pct / 100) * (height - padding * 2);
    return { x, y, p };
  });
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const prev = points.length >= 2 ? points[points.length - 2] : null;
  const delta = prev ? last.pct - prev.pct : null;

  return (
    <div className="rounded-md border border-paper-line-strong bg-paper/60 p-3">
      <p className="m-0 text-xs font-medium text-ink">{trend.domain}</p>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={`Evolução — ${trend.domain}`}>
        <line
          x1={padding}
          x2={width - padding}
          y1={height - padding}
          y2={height - padding}
          stroke="var(--color-paper-line-strong)"
          strokeWidth={1}
        />
        <path d={path} fill="none" stroke="var(--color-chart)" strokeWidth={2} />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r={3} fill="var(--color-chart)">
            <title>
              {formatDate(c.p.assessedAt)} · {c.p.pct}%
            </title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
        <span className="text-ink-faint">{last.pct}% na última</span>
        {delta === null ? (
          <span className="text-[11px] text-ink-faint">Linha de base</span>
        ) : delta > 0 ? (
          <span className="text-[11px] font-semibold text-status-positive-text">▲ +{delta}pp vs. anterior</span>
        ) : delta < 0 ? (
          <span className="text-[11px] font-semibold text-status-negative-text">▼ {delta}pp vs. anterior</span>
        ) : (
          <span className="text-[11px] text-ink-faint">= estável vs. anterior</span>
        )}
      </div>
    </div>
  );
}

function TeachingTipsDrawer({ guide }: { guide: SubareaTeachingGuide }) {
  return (
    <div className="mb-3 rounded-lg border border-accent-2-300/60 bg-accent-2-100/30 p-3.5 text-xs text-ink-soft">
      {guide.intro && <p className="m-0 mb-2.5 leading-relaxed text-ink">{guide.intro}</p>}
      <div className="flex flex-col gap-3">
        {guide.exercises.map((ex, idx) => (
          <div key={idx} className="rounded-md border border-paper-line bg-paper/90 p-2.5">
            <p className="m-0 font-bold text-ink">{ex.title}</p>
            <ul className="m-0 mt-1.5 flex flex-col gap-1 pl-4">
              <li>
                <span className="font-semibold text-ink">Nível básico:</span> {ex.basic}
              </li>
              <li>
                <span className="font-semibold text-ink">Nível intermediário:</span> {ex.intermediate}
              </li>
              <li>
                <span className="font-semibold text-ink">Nível avançado:</span> {ex.advanced}
              </li>
              {ex.variation && (
                <li>
                  <span className="font-semibold text-ink">Variação:</span> {ex.variation}
                </li>
              )}
            </ul>
          </div>
        ))}
        {guide.extraActivity && (
          <div className="rounded-md border border-paper-line bg-paper/90 p-2.5">
            <p className="m-0 font-bold text-ink">{guide.extraActivity.title}</p>
            <p className="m-0 mt-1 leading-relaxed">{guide.extraActivity.description}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function AssessmentForm({
  patientId,
  protocol,
  autosave,
}: {
  patientId: string;
  protocol: ProtocolTabData;
  /** Cada toque já grava (avaliação em ambiente naturalístico): sem botão Salvar nem histórico. */
  autosave?: { initialScores: Record<string, number>; onScore: (itemId: string, score: number | null) => void };
}) {
  const router = useRouter();
  const latest = protocol.assessments[protocol.assessments.length - 1] ?? null;
  const [scores, setScores] = useState<Record<string, number>>(autosave?.initialScores ?? latest?.scores ?? {});
  const [selectedLevel, setSelectedLevel] = useState<string>("all");
  const [openTipsByDomain, setOpenTipsByDomain] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const isMeusProgressos = protocol.name === "meus_progressos";
  const levels = useMemo(
    () => [...new Set(protocol.items.map((i) => i.level).filter((l): l is string => Boolean(l)))],
    [protocol.items],
  );
  const visibleItems = useMemo(
    () => (selectedLevel === "all" ? protocol.items : protocol.items.filter((i) => i.level === selectedLevel)),
    [protocol.items, selectedLevel],
  );
  const domains = useMemo(() => [...new Set(visibleItems.map((i) => i.domain))], [visibleItems]);
  const values = useMemo(() => scoreValues(protocol.scale), [protocol.scale]);

  const totalItems = protocol.items.length;
  const scoredCount = useMemo(() => Object.keys(scores).length, [scores]);
  const pct = totalItems > 0 ? Math.round((scoredCount / totalItems) * 100) : 0;

  function setItemScore(itemId: string, value: number) {
    setScores((prev) => ({ ...prev, [itemId]: value }));
    autosave?.onScore(itemId, value);
  }

  function clearItemScore(itemId: string) {
    if (scores[itemId] !== undefined) autosave?.onScore(itemId, null);
    setScores((prev) => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }

  function handleSubmit() {
    setError(null);
    setSuccess(false);
    const formData = new FormData();
    formData.set("scores", JSON.stringify(scores));
    startTransition(async () => {
      const result = await submitProtocolAssessment(patientId, protocol.id, formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSuccess(true);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="sticky top-0 z-10 -mx-2 flex flex-col gap-2 border-b border-paper-line-strong bg-paper/95 px-3 py-3 shadow-xs backdrop-blur-md sm:mx-0 sm:rounded-xl sm:border sm:p-4 md:top-[61px] lg:gap-1.5 lg:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-ink">Progresso do Protocolo</span>
            <span className="rounded-full bg-paper-line-strong px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
              {scoredCount} de {totalItems} avaliados
            </span>
          </div>
          <span className="font-bold text-accent">{pct}% concluído</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-line-strong">
          <div
            className="h-full rounded-full bg-accent transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        {isMeusProgressos && (
          <p className="m-0 text-[11px] text-ink-faint">
            Referência do instrumento: Meus Progressos — {MEUS_PROGRESSOS_AUTHORS}.
          </p>
        )}

        {protocol.scale.legend && (
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-ink-soft">
            {Object.entries(protocol.scale.legend).map(([key, text]) => (
              <span key={key}>
                <strong className="text-ink">{key}:</strong> {text}
              </span>
            ))}
          </div>
        )}

        {levels.length > 1 && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 pb-0.5 scroll-smooth">
            <span className="whitespace-nowrap text-[11px] font-semibold text-ink-faint">Área / Nível:</span>
            <button
              type="button"
              onClick={() => setSelectedLevel("all")}
              aria-pressed={selectedLevel === "all"}
              className={`min-h-[36px] whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors lg:min-h-[30px] lg:px-2.5 lg:py-0.5 ${
                selectedLevel === "all"
                  ? "border-accent bg-accent text-white"
                  : "border-paper-line-strong bg-paper text-ink-soft hover:border-ink-soft"
              }`}
            >
              Todas ({scoredCount}/{totalItems})
            </button>
            {levels.map((lvl) => {
              const lvlItems = protocol.items.filter((i) => i.level === lvl);
              const lvlScored = lvlItems.filter((i) => scores[i.id] !== undefined).length;
              const isSelected = selectedLevel === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSelectedLevel(lvl)}
                  aria-pressed={isSelected}
                  className={`min-h-[36px] whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors lg:min-h-[30px] lg:px-2.5 lg:py-0.5 ${
                    isSelected
                      ? "border-accent bg-accent text-white"
                      : "border-paper-line-strong bg-paper text-ink-soft hover:border-ink-soft"
                  }`}
                >
                  {lvl} ({lvlScored}/{lvlItems.length})
                </button>
              );
            })}
          </div>
        )}

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 pb-0.5 scroll-smooth">
          <span className="whitespace-nowrap text-[11px] font-semibold text-ink-faint">Atalho por subárea:</span>
          {domains.map((d) => {
            const domainItems = visibleItems.filter((i) => i.domain === d);
            const domainScored = domainItems.filter((i) => scores[i.id] !== undefined).length;
            const isComplete = domainScored === domainItems.length && domainItems.length > 0;
            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  const el = document.getElementById(`domain-${d.replace(/\s+/g, "-")}`);
                  el?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className={`flex min-h-[38px] touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-all active:scale-95 lg:min-h-[30px] lg:px-2.5 lg:py-0.5 ${
                  isComplete
                    ? "border-status-positive-border bg-status-positive-bg text-status-positive-text"
                    : domainScored > 0
                    ? "border-accent-2-300 bg-accent-2-100 text-accent-2-700"
                    : "border-paper-line-strong bg-paper text-ink-soft hover:border-ink-soft"
                }`}
              >
                <span>{d}</span>
                <span className="rounded-full border border-current px-1.5 py-0.2 text-[10px] opacity-85">
                  {domainScored}/{domainItems.length}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-8 ${autosave ? "" : "lg:grid-cols-[1fr_320px]"}`}>
        <div className="flex flex-col gap-6">
          {domains.map((domain) => {
            const domainItems = visibleItems.filter((i) => i.domain === domain);
            const firstFailureIdx = isMeusProgressos
              ? domainItems.findIndex((i) => scores[i.id] !== undefined && scores[i.id] < protocol.scale.max)
              : -1;
            const teachingGuide = isMeusProgressos ? MEUS_PROGRESSOS_TEACHING_TIPS[domain] : undefined;
            const tipsOpen = Boolean(openTipsByDomain[domain]);

            return (
              <section
                key={domain}
                id={`domain-${domain.replace(/\s+/g, "-")}`}
                className="scroll-mt-48 rounded-xl border border-paper-line-strong bg-paper/40 p-4 sm:p-5 md:scroll-mt-56 lg:p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-paper-line-strong pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h6 style={{ color: "var(--color-accent-2-600)" }} className="m-0 font-bold text-base">
                      {domain}
                    </h6>
                    {domainItems[0]?.level && (
                      <span className="rounded-md bg-paper-line-strong px-2 py-0.5 text-[11px] text-ink-soft">
                        {domainItems[0].level}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {teachingGuide && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenTipsByDomain((prev) => ({ ...prev, [domain]: !prev[domain] }))
                        }
                        aria-expanded={tipsOpen}
                        className="rounded-md border border-accent-2-300 bg-paper px-2.5 py-1 text-xs font-semibold text-accent-2-700 hover:bg-accent-2-100/60"
                      >
                        {tipsOpen ? "Ocultar dicas de ensino" : "Dicas de ensino"}
                      </button>
                    )}
                    <span className="text-xs text-ink-faint">
                      {domainItems.filter((i) => scores[i.id] !== undefined).length} de {domainItems.length} pontuados
                    </span>
                  </div>
                </div>

                {teachingGuide && tipsOpen && <TeachingTipsDrawer guide={teachingGuide} />}

                <div className="flex flex-col gap-3 lg:gap-2">
                  {domainItems.map((item, idx) => {
                    const isPriorityGoal = firstFailureIdx === idx;
                    const isProbeSuggestion =
                      firstFailureIdx >= 0 &&
                      idx > firstFailureIdx &&
                      idx <= firstFailureIdx + 3 &&
                      scores[item.id] === undefined;
                    const isNotVerified = scores[item.id] === undefined;

                    return (
                      <div
                        key={item.id}
                        className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between lg:gap-4 lg:px-3.5 lg:py-2 ${
                          isPriorityGoal
                            ? "border-amber-400/80 bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/20"
                            : "border-paper-line-strong bg-paper/80 hover:border-ink-faint/50 hover:bg-paper"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-ink">{item.itemCode}</span>
                            {isPriorityGoal && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                                Objetivo prioritário
                              </span>
                            )}
                            {isProbeSuggestion && (
                              <span className="rounded-full border border-accent-2-300 bg-accent-2-100/60 px-2 py-0.5 text-[10px] font-semibold text-accent-2-700">
                                Sondar (próximo passo)
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-ink-soft lg:mt-0.5">{item.description}</p>
                        </div>

                        <div className="seg min-h-[48px] shrink-0 touch-manipulation self-start sm:self-center lg:min-h-[36px]">
                          {values.map((value) => (
                            <label
                              key={value}
                              className="seg-opt min-h-[48px] min-w-[48px] cursor-pointer touch-manipulation justify-center font-bold text-sm active:scale-95 transition-transform focus-within:ring-2 focus-within:ring-accent lg:min-h-[36px] lg:min-w-[40px] lg:text-xs"
                            >
                              <input
                                type="radio"
                                name={`score-${item.id}`}
                                checked={scores[item.id] === value}
                                onChange={() => setItemScore(item.id, value)}
                                className="sr-only"
                              />
                              {protocol.scale.labels[value]}
                            </label>
                          ))}
                          {protocol.scale.notVerifiedLabel && (
                            <label
                              className="seg-opt min-h-[48px] min-w-[48px] cursor-pointer touch-manipulation justify-center font-bold text-sm active:scale-95 transition-transform focus-within:ring-2 focus-within:ring-accent lg:min-h-[36px] lg:min-w-[40px] lg:text-xs"
                              title="Marcar como Não verificado"
                            >
                              <input
                                type="radio"
                                name={`score-${item.id}`}
                                checked={isNotVerified}
                                onChange={() => clearItemScore(item.id)}
                                className="sr-only"
                              />
                              {protocol.scale.notVerifiedLabel}
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {!autosave && (
        <aside className="flex flex-col gap-4">
          <div className="rounded-xl border border-paper-line-strong bg-paper/60 p-4">
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3 font-semibold">
              Evolução por subárea
            </h6>
            {protocol.domainTrends.length === 0 ? (
              <p className="text-xs text-ink-faint">Ainda sem avaliações suficientes para comparar.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {protocol.domainTrends.map((trend) => (
                  <DomainTrendChart key={trend.domain} trend={trend} />
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-paper-line-strong bg-paper/60 p-4">
            <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-3 font-semibold">
              Histórico de avaliações
            </h6>
            {protocol.assessments.length === 0 ? (
              <p className="text-xs text-ink-faint">Nenhuma avaliação aplicada ainda.</p>
            ) : (
              <ul className="m-0 flex flex-col gap-2 pl-0 text-xs text-ink-soft" style={{ listStyle: "none" }}>
                {[...protocol.assessments].reverse().map((a) => (
                  <li key={a.id} className="border-b border-paper-line-strong pb-1.5 last:border-0 last:pb-0">
                    <span className="font-semibold text-ink">{formatDate(a.assessedAt)}</span> · {a.assessedByName}
                    <div className="text-[11px] text-ink-faint">
                      {Object.keys(a.scores).length} de {totalItems} marcos pontuados
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
        )}
      </div>

      {!autosave && (
      <div className="sticky bottom-4 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-paper-line-strong bg-paper/95 p-3.5 shadow-lg backdrop-blur-md sm:p-4">
        <div className="flex flex-col">
          <span className="text-xs font-bold text-ink">
            {scoredCount} de {totalItems} itens avaliados ({pct}%)
          </span>
          <span className="text-[11px] text-ink-faint">
            {success ? "Avaliação gravada com sucesso!" : error ? error : "Pronto para registrar avaliação de hoje"}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {error && <p className="text-xs text-status-negative-text font-medium">{error}</p>}
          {success && (
            <p className="text-xs font-medium" style={{ color: "var(--status-realizada)" }}>
              ✓ Registrado!
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary min-h-[48px] px-6 text-sm font-semibold touch-manipulation active:scale-95 transition-transform"
            disabled={isPending}
            onClick={handleSubmit}
          >
            {isPending ? "Salvando…" : "Salvar avaliação de hoje"}
          </button>
        </div>
      </div>
      )}
    </div>
  );
}

export function ProtocolAssessmentPanel({
  patientId,
  clinicId,
  protocols,
  initialProtocolId,
  reinforcerHistory = [],
}: {
  patientId: string;
  clinicId?: string;
  protocols: ProtocolTabData[];
  initialProtocolId?: string;
  reinforcerHistory?: ReinforcerAssessmentRecord[];
}) {
  const requestedMatch = initialProtocolId
    ? (protocols.find((p) => p.id === initialProtocolId || p.name === initialProtocolId) ?? null)
    : null;
  const initialId = requestedMatch?.id ?? protocols[0]?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [subTab, setSubTab] = useState<"checklist" | "reinforcers">("checklist");
  const selected = protocols.find((p) => p.id === selectedId) ?? null;

  if (protocols.length === 0) {
    return (
      <div className="card">
        <p className="text-sm text-ink-soft">
          Nenhum protocolo ativo com marcos cadastrados e visíveis para você ainda. Peça ao gestor para cadastrar
          ou ativar o protocolo em Cadastros → Protocolos.
        </p>
      </div>
    );
  }

  const showReinforcersTab = selected?.name === "meus_progressos" && Boolean(clinicId);

  return (
    <div className="flex flex-col gap-6">
      {protocols.length > 1 && (
        <div className="seg w-fit" role="group" aria-label="Escolha o protocolo a aplicar">
          {protocols.map((p) => (
            <button
              key={p.id}
              type="button"
              className="seg-btn"
              aria-pressed={p.id === selectedId}
              onClick={() => {
                setSelectedId(p.id);
                setSubTab("checklist");
              }}
            >
              {PROTOCOL_LABEL[p.name] ?? p.name}
            </button>
          ))}
        </div>
      )}

      {showReinforcersTab && (
        <div className="flex gap-4 border-b border-paper-line" role="tablist" aria-label="Seções do Meus Progressos">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "checklist"}
            onClick={() => setSubTab("checklist")}
            className={`border-b-2 px-1 pb-2.5 text-sm font-semibold ${
              subTab === "checklist" ? "border-accent text-ink" : "border-transparent text-ink-faint"
            }`}
          >
            Checklist de Habilidades (200)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "reinforcers"}
            onClick={() => setSubTab("reinforcers")}
            className={`border-b-2 px-1 pb-2.5 text-sm font-semibold ${
              subTab === "reinforcers" ? "border-accent text-ink" : "border-transparent text-ink-faint"
            }`}
          >
            Avaliação de Reforçadores
          </button>
        </div>
      )}

      {selected && subTab === "checklist" && (
        <AssessmentForm key={selected.id} patientId={patientId} protocol={selected} />
      )}

      {showReinforcersTab && subTab === "reinforcers" && clinicId && (
        <ReinforcerAssessmentPanel patientId={patientId} clinicId={clinicId} history={reinforcerHistory} />
      )}
    </div>
  );
}
