"use client";

import React, { useState, useEffect, useRef, useMemo, useTransition, useDeferredValue } from "react";
import { RevealCpf } from "./reveal-cpf";
import { InteressadoRapidoDialog } from "../interessado-rapido-dialog";
import { useRouter } from "next/navigation";
import {
  Search,
  UserPlus,
  X,
  UserX,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Filter,
  Calendar,
  MoreHorizontal,
} from "lucide-react";
import { FixedSizeList, ListChildComponentProps } from "react-window";
import { PatientFormattedDisplay, PatientStatusBadge } from "@/components/patient-formatted-display";
import { formatDateBR } from "@/lib/format";
import { inactivatePatient, deletePatient } from "./actions";
import { PageContainer } from "@/components/page-container";
import { visiblePills, type PatientPill, type PillTone } from "@/lib/patient-pills-pure";
import { PatientDemographicFilters } from "@/components/patient-demographic-filters";
import {
  collectInsurerOptions,
  matchesAgeBucket,
  matchesGenderFilter,
  matchesInsurerFilter,
} from "@/lib/patient-filters-pure";

export interface PatientRow {
  id: string;
  full_name: string;
  status: string | null;
  birth_date?: string | null;
  sexo?: string | null;
  created_at?: string;
  evaluated_at?: string | null;
  first_session_at?: string | null;
  cpf?: string | null;
  guardian_name?: string | null;
  insurer_name?: string | null;
  insurer_color?: string | null;
  journey_label: string;
  /** Pendências do paciente (RG, laudo, guia vencendo...), já ordenadas por urgência. */
  pills: PatientPill[];
}

interface PatientListClientProps {
  rows: PatientRow[];
  /** Filtro inicial da lista (?filtro=pendencias: vindo da faixa "Precisa de você agora"). */
  initialFilter?: "pendencias" | null;
}

/**
 * Modal de Confirmação para inativação de paciente
 */
function InactivateConfirmModal({
  isOpen,
  patientName,
  isPending,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  patientName: string;
  isPending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-xl border border-paper-line-strong bg-paper p-6 shadow-2xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="rounded-full bg-rose-100 dark:bg-rose-950/80 p-3 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-ink">Inativar Paciente</h3>
            <p className="text-xs text-ink-faint">Confirmação de alteração de status</p>
          </div>
        </div>

        <p className="text-sm text-ink-soft leading-relaxed">
          Tem certeza que deseja inativar o paciente{" "}
          <strong className="font-semibold text-ink">{patientName}</strong>?
        </p>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="rounded-lg border border-paper-line-strong bg-paper px-4 py-2 text-sm font-medium text-ink hover:bg-paper-line transition-colors disabled:opacity-50 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className="inline-flex items-center justify-center rounded-lg bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white px-4 py-2 text-sm font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isPending ? "Inativando..." : "Confirmar Inativação"}
          </button>
        </div>
      </div>
    </div>
  );
}

const PILL_TONE_CLASS: Record<PillTone, string> = {
  urgent: "border-rose-200 bg-rose-50 text-rose-800",
  missing: "border-amber-200 bg-amber-50 text-amber-800",
  progress: "border-sky-200 bg-sky-50 text-sky-800",
};

/**
 * Pendências do paciente na linha: até 2 pílulas e "+N". Um único botão, porque o
 * clique em qualquer uma abre o mesmo diálogo (resolver ali mesmo, sem trocar de tela).
 */
function PillsButton({ pills, onOpen }: { pills: PatientPill[]; onOpen: () => void }) {
  if (pills.length === 0) return null;
  const { shown, extra } = visiblePills(pills, 2);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      title={pills.map((p) => p.detail).join("\n")}
      aria-label={`Resolver ${pills.length} ${pills.length === 1 ? "pendência" : "pendências"}`}
      className="flex shrink-0 items-center gap-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#841B4D] cursor-pointer"
    >
      {shown.map((pill) => (
        <span key={pill.key} className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PILL_TONE_CLASS[pill.tone]}`}>
          {pill.label}
        </span>
      ))}
      {extra > 0 && <span className="text-[11px] font-semibold text-ink-soft">+{extra}</span>}
    </button>
  );
}

type SheetSection = "pendencias" | "cadastro" | "situacao";

/**
 * Item individual de paciente. Linha, pílulas, status e "Editar cadastro" abrem o MESMO
 * painel lateral da ficha (só muda a seção em que ele abre).
 */
const PatientListItem = React.memo(function PatientListItem({
  patient,
  onInactivate,
  onDelete,
}: {
  patient: PatientRow;
  onInactivate: (p: PatientRow) => void;
  onDelete: (p: PatientRow) => void;
}) {
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);
  const openSheet = (secao: SheetSection) => router.push(`/recepcao/pacientes/${patient.id}?secao=${secao}`);

  const displayDate = patient.birth_date
    ? formatDateBR(patient.birth_date)
    : patient.created_at
    ? formatDateBR(patient.created_at)
    : "—";

  const handleCardClick = () => openSheet(patient.pills.length > 0 ? "pendencias" : "situacao");

  return (
    <div
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleCardClick();
        }
      }}
      role="button"
      tabIndex={0}
      className="group flex flex-col sm:flex-row sm:items-center justify-between rounded-lg border border-paper-line-strong bg-paper/70 px-4 py-3 text-sm transition-all duration-150 hover:bg-[#841B4D]/5 hover:border-[#841B4D]/40 hover:shadow-xs cursor-pointer gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#841B4D]"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0 flex-1 group/link">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <PatientFormattedDisplay
            name={patient.full_name}
            patientId={patient.id}
            healthPlanName={patient.insurer_name}
            healthPlanColor={patient.insurer_color}
            size="md"
            subtitle={
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-faint">
                <span className="group-hover/link:text-[#841B4D] transition-colors font-medium">
                  {patient.journey_label}
                </span>
                {patient.guardian_name && (
                  <>
                    <span>•</span>
                    <span>Resp: {patient.guardian_name}</span>
                  </>
                )}
                {patient.cpf && (
                  <>
                    <span>•</span>
                    <RevealCpf patientId={patient.id} masked={patient.cpf} />
                  </>
                )}
              </div>
            }
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs text-ink-soft font-mono shrink-0 sm:px-3">
          <Calendar className="h-3.5 w-3.5 text-ink-faint shrink-0" />
          <span>Nasc: {displayDate}</span>
        </div>

        {/* Coluna 3: pendências (clicar abre o diálogo para resolver) e status */}
        <div className="shrink-0 flex items-center gap-2">
          <PillsButton pills={patient.pills} onOpen={() => openSheet("pendencias")} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openSheet("situacao");
            }}
            onKeyDown={(e) => e.stopPropagation()}
            title="Ver situação do paciente"
            className="cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#841B4D]"
          >
            <PatientStatusBadge status={patient.status || "ativo"} size="md" />
          </button>
        </div>
      </div>

      {/* Coluna 4: Célula de Ações com Tooltips (e.stopPropagation para isolar ações) */}
      <div
        className="flex items-center shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-paper-line-strong/50"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openSheet("cadastro");
          }}
          className="btn btn-secondary text-xs"
          aria-label={`Editar cadastro de ${patient.full_name}`}
        >
          Editar cadastro
        </button>

        {moreOpen && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMoreOpen(false);
                onInactivate(patient);
              }}
              className="ml-3 text-xs text-status-negative-text"
              aria-label="Inativar Paciente"
            >
              Inativar
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMoreOpen(false);
                onDelete(patient);
              }}
              className="ml-3 text-xs text-status-negative-text"
              aria-label="Excluir Paciente"
            >
              Excluir
            </button>
          </>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMoreOpen((v) => !v);
          }}
          aria-label="Mais ações"
          aria-expanded={moreOpen}
          title="Mais ações"
          className="ml-2 rounded p-1.5 text-ink-faint hover:bg-paper-line hover:text-ink cursor-pointer"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
});

interface VirtualizedItemData {
  items: PatientRow[];
  onInactivate: (p: PatientRow) => void;
  onDelete: (p: PatientRow) => void;
}

const VirtualizedPatientRow = React.memo(({ index, style, data }: ListChildComponentProps<VirtualizedItemData>) => {
  const patient = data.items[index];
  if (!patient) return null;
  return (
    <div style={{ ...style, paddingBottom: "8px" }}>
      <PatientListItem patient={patient} onInactivate={data.onInactivate} onDelete={data.onDelete} />
    </div>
  );
});
VirtualizedPatientRow.displayName = "VirtualizedPatientRow";

/** Minúsculo e sem acento: "João" casa com "joao". */
function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function PatientListClient({ rows, initialFilter = null }: PatientListClientProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter ?? "todos");
  const [insurerFilter, setInsurerFilter] = useState<string>("");
  const [ageFilter, setAgeFilter] = useState<string>("");
  const [genderFilter, setGenderFilter] = useState<string>("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const insurerOptions = useMemo(() => collectInsurerOptions(rows.map((r) => r.insurer_name)), [rows]);

  const [targetPatient, setTargetPatient] = useState<PatientRow | null>(null);
  const [deleteTargetPatient, setDeleteTargetPatient] = useState<PatientRow | null>(null);
  const [isPending, startTransition] = useTransition();

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Busca instantânea (estilo spotlight): filtra a cada tecla. O valor adiado
  // mantém a digitação fluida mesmo com a lista grande.
  const deferredQuery = useDeferredValue(searchQuery);
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isInputFocused =
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.getAttribute("contenteditable") === "true";

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === "/" && !isInputFocused) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const searchTokens = useMemo(() => normalizeSearch(deferredQuery).split(/\s+/).filter(Boolean), [deferredQuery]);

  const filteredRows = useMemo(() => {
    return rows.filter((p) => {
      if (statusFilter === "pendencias") {
        if (p.pills.length === 0) return false;
      } else if (statusFilter !== "todos") {
        const normStatus = (p.status || "ativo").toLowerCase();
        if (statusFilter === "ativo" && normStatus !== "ativo") return false;
        if (statusFilter === "avaliacao" && !normStatus.includes("avaliacao")) return false;
        if (statusFilter === "inativo" && normStatus !== "inativo") return false;
      }

      if (!matchesInsurerFilter(p.insurer_name, insurerFilter)) return false;
      if (!matchesAgeBucket(p.birth_date, ageFilter)) return false;
      if (!matchesGenderFilter(p.sexo, genderFilter)) return false;

      // Busca: cada palavra digitada precisa aparecer em algum campo (sem
      // acento e sem diferenciar maiúscula). Ex.: "gab mar" acha Gabriel
      // com responsável Maria.
      if (searchTokens.length === 0) return true;
      const haystack = normalizeSearch(
        [p.full_name, p.guardian_name, p.insurer_name, p.status, p.journey_label, formatDateBR(p.birth_date)].join(" "),
      );
      const cpfDigits = (p.cpf || "").replace(/\D/g, "");
      return searchTokens.every((t) => {
        if (haystack.includes(t)) return true;
        const digits = t.replace(/\D/g, "");
        return digits.length > 0 && cpfDigits.includes(digits);
      });
    });
  }, [rows, searchTokens, statusFilter, insurerFilter, ageFilter, genderFilter]);

  const paginatedRows = useMemo(() => {
    if (pageSize === 0) return filteredRows; // Sem limite (exibir todos)
    const startIndex = (currentPage - 1) * pageSize;
    return filteredRows.slice(startIndex, startIndex + pageSize);
  }, [filteredRows, currentPage, pageSize]);

  const totalPages = pageSize > 0 ? Math.ceil(filteredRows.length / pageSize) : 1;

  const itemData = useMemo<VirtualizedItemData>(
    () => ({
      items: paginatedRows,
      onInactivate: (p: PatientRow) => setTargetPatient(p),
      onDelete: (p: PatientRow) => setDeleteTargetPatient(p),
    }),
    [paginatedRows]
  );

  const handleConfirmInactivate = () => {
    if (!targetPatient) return;

    startTransition(async () => {
      const res = await inactivatePatient(targetPatient.id);
      if (res.success) {
        setTargetPatient(null);
      } else {
        alert(res.error || "Houve um erro ao inativar o paciente.");
      }
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTargetPatient) return;

    startTransition(async () => {
      const res = await deletePatient(deleteTargetPatient.id);
      if (res.success) {
        setDeleteTargetPatient(null);
      } else {
        alert(res.error || "Houve um erro ao excluir o paciente.");
      }
    });
  };

  const startRecord = filteredRows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRecord = pageSize > 0 ? Math.min(currentPage * pageSize, filteredRows.length) : filteredRows.length;

  return (
    <PageContainer>
      <InactivateConfirmModal
        isOpen={!!targetPatient}
        patientName={targetPatient?.full_name || ""}
        isPending={isPending}
        onConfirm={handleConfirmInactivate}
        onClose={() => setTargetPatient(null)}
      />

      {deleteTargetPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-xl border border-paper-line-strong bg-paper p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-rose-100 dark:bg-rose-950/80 p-3 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink">Excluir Paciente (Gestor)</h3>
                <p className="text-xs text-ink-faint">Remoção permanente de cadastro</p>
              </div>
            </div>

            <p className="text-sm text-ink-soft leading-relaxed">
              Tem certeza que deseja excluir o cadastro do paciente <strong>{deleteTargetPatient.full_name}</strong>? Esta ação não pode ser desfeita.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTargetPatient(null)}
                disabled={isPending}
                className="btn btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isPending}
                className="btn bg-rose-600 hover:bg-rose-700 text-white text-xs"
              >
                {isPending ? "Excluindo…" : "Excluir Paciente"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <InteressadoRapidoDialog
          triggerClassName="inline-flex items-center justify-center gap-2 rounded-lg bg-[#841B4D] hover:bg-[#6c163f] active:bg-[#541131] text-white px-5 py-2.5 text-sm font-semibold shadow-md hover:shadow-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#841B4D] focus-visible:ring-offset-2 shrink-0 cursor-pointer"
          triggerContent={
            <>
              <UserPlus className="h-4 w-4 shrink-0" />
              <span>Novo paciente</span>
            </>
          }
        />

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1 lg:max-w-2xl">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-faint pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Buscar por nome, responsável, plano ou CPF... (Ctrl + K)"
              className="w-full rounded-lg border border-paper-line-strong bg-paper/80 pl-10 pr-20 py-2.5 text-sm text-ink placeholder:text-ink-faint transition-all focus:border-[#841B4D] focus:bg-paper focus:outline-none focus:ring-2 focus:ring-[#841B4D]/20"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchChange("")}
                  className="p-1 rounded-md text-ink-faint hover:text-ink hover:bg-paper-line transition-colors cursor-pointer"
                  title="Limpar busca"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <kbd className="hidden sm:inline-flex items-center rounded border border-paper-line-strong bg-paper-line/50 px-1.5 py-0.5 text-[10px] font-mono font-medium text-ink-faint select-none">
                Ctrl K
              </kbd>
            </div>
          </div>

          <div className="relative shrink-0">
            <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-ink-faint">
              <Filter className="h-3.5 w-3.5" />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="rounded-lg border border-paper-line-strong bg-paper/80 pl-9 pr-8 py-2.5 text-sm text-ink font-medium transition-all focus:border-[#841B4D] focus:outline-none focus:ring-2 focus:ring-[#841B4D]/20 cursor-pointer appearance-none"
            >
              <option value="todos">Todos os Status</option>
              <option value="pendencias">Com pendência</option>
              <option value="ativo">Ativo</option>
              <option value="avaliacao">Avaliação</option>
              <option value="inativo">Inativo</option>
            </select>
          </div>
        </div>
      </div>

      <PatientDemographicFilters
        insurerOptions={insurerOptions}
        insurer={insurerFilter}
        age={ageFilter}
        gender={genderFilter}
        onInsurerChange={(v) => {
          setInsurerFilter(v);
          setCurrentPage(1);
        }}
        onAgeChange={(v) => {
          setAgeFilter(v);
          setCurrentPage(1);
        }}
        onGenderChange={(v) => {
          setGenderFilter(v);
          setCurrentPage(1);
        }}
        onClear={() => {
          setInsurerFilter("");
          setAgeFilter("");
          setGenderFilter("");
          setCurrentPage(1);
        }}
      />

      {filteredRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-paper-line-strong bg-paper/30 py-16 px-4 text-center">
          <div className="rounded-full bg-paper-line/50 p-3 mb-3 text-ink-faint">
            <UserX className="h-8 w-8" />
          </div>
          <h3 className="text-base font-semibold text-ink mb-4">
            Nenhum paciente encontrado
          </h3>
          {(searchQuery || statusFilter !== "todos" || insurerFilter || ageFilter || genderFilter) && (
            <button
              onClick={() => {
                handleSearchChange("");
                setStatusFilter("todos");
                setInsurerFilter("");
                setAgeFilter("");
                setGenderFilter("");
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-paper-line-strong bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:border-[#841B4D] transition-all cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="w-full rounded-lg border border-paper-line-strong bg-paper/30 p-1">
            <FixedSizeList
              height={600}
              itemCount={paginatedRows.length}
              itemSize={72}
              width="100%"
              itemData={itemData}
            >
              {VirtualizedPatientRow}
            </FixedSizeList>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-paper-line-strong pt-4 px-1 text-xs text-ink-soft">
            <div>
              Exibindo <span className="font-semibold text-ink">{startRecord}</span> -{" "}
              <span className="font-semibold text-ink">{endRecord}</span> de{" "}
              <span className="font-semibold text-ink">{filteredRows.length}</span> pacientes
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <span>Itens por página:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="rounded border border-paper-line-strong bg-paper px-2 py-1 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-[#841B4D] cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                    disabled={currentPage === 1}
                    className="p-1.5 rounded border border-paper-line-strong bg-paper text-ink hover:bg-paper-line transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title="Página Anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-medium px-2">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                    disabled={currentPage === totalPages}
                    className="p-1.5 rounded border border-paper-line-strong bg-paper text-ink hover:bg-paper-line transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title="Próxima Página"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
