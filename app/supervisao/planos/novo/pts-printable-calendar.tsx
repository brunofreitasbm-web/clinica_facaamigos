"use client";

import React from "react";
import { Logo } from "@/components/brand/logo";
import type { ClinicIdentity } from "@/lib/clinic-identity";

export type ConflictStatus =
  | "OK"
  | "HORARIO_ALTERADO"
  | "DIA_ALTERADO"
  | "TURNO_ALTERADO"
  | "MANUAL_REQUIRED";

export type CalendarSessionEvent = {
  id: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: string;
  disciplineLabel: string;
  // Terapeuta/sala reais (profiles.id / rooms.id) — null enquanto a linha
  // não tiver um terapeuta direcionado real ou nenhuma sala livre for
  // encontrada; nesse caso conflictStatus é sempre "MANUAL_REQUIRED" e a
  // sessão não é persistida como appointment (ver actions.ts).
  therapistId: string | null;
  roomId: string | null;
  therapistName?: string;
  roomName?: string;
  shift: "MANHA" | "TARDE" | "NOITE";
  timeSlot: string;
  conflictStatus?: ConflictStatus;
  conflictNote?: string;
};

export type MonthPrintability = {
  allowed: boolean;
  reason: string;
  isCurrent: boolean;
  unlockDate: Date | null;
  label: string;
};

/**
 * Regra de Liberação de Impressão Timbrada:
 * - Mês Corrente (Atual) ou histórico: Sempre liberado.
 * - Mês Seguinte (Subsequente): Liberado apenas a partir de 10 dias de antecedência do início do próximo mês.
 * - Meses Futuros (M+2 em diante): Bloqueados para impressão.
 */
export function checkMonthPrintability(monthKey: string, currentDate: Date = new Date()): MonthPrintability {
  const [yearStr, monthStr] = monthKey.split("-");
  const targetYear = parseInt(yearStr, 10);
  const targetMonth = parseInt(monthStr, 10) - 1; // 0-indexed (0 = Jan, 8 = Set)

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();
  const currentDay = currentDate.getDate();

  const monthDate = new Date(targetYear, targetMonth, 1);
  const monthLabel = monthDate.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const formattedMonthLabel = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

  if (targetYear < currentYear || (targetYear === currentYear && targetMonth <= currentMonth)) {
    const isCurrent = targetYear === currentYear && targetMonth === currentMonth;
    return {
      allowed: true,
      reason: isCurrent ? "Mês Corrente (Liberado)" : "Mês Anterior (Liberado)",
      isCurrent,
      unlockDate: null,
      label: formattedMonthLabel,
    };
  }

  const isNextMonth =
    (targetYear === currentYear && targetMonth === currentMonth + 1) ||
    (targetYear === currentYear + 1 && currentMonth === 11 && targetMonth === 0);

  if (isNextMonth) {
    const lastDayOfCurrentMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    // Ex: Em setembro (30 dias), 30 - 9 = 21 (liberado nos dias 21, 22, 23, 24, 25, 26, 27, 28, 29, 30 -> 10 dias de antecedência)
    const unlockDay = Math.max(1, lastDayOfCurrentMonth - 9);
    const unlockDate = new Date(currentYear, currentMonth, unlockDay);

    const allowed = currentDay >= unlockDay;
    return {
      allowed,
      reason: allowed
        ? "Mês Seguinte (Liberado - dentro dos 10 dias de antecedência)"
        : `Liberado para impressão em ${unlockDate.toLocaleDateString("pt-BR")}`,
      isCurrent: false,
      unlockDate,
      label: formattedMonthLabel,
    };
  }

  // Meses posteriores (M+2 em diante)
  const prevMonthDate = new Date(targetYear, targetMonth, 0);
  const unlockDay = Math.max(1, prevMonthDate.getDate() - 9);
  const unlockDate = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth(), unlockDay);

  return {
    allowed: false,
    reason: `Liberado para impressão em ${unlockDate.toLocaleDateString("pt-BR")}`,
    isCurrent: false,
    unlockDate,
    label: formattedMonthLabel,
  };
}

export type PTSPrintableCalendarProps = {
  patientName: string;
  patientId?: string;
  guardianName?: string;
  guardianPhone?: string;
  planName?: string;
  startDate: string;
  validUntil: string;
  sessions: CalendarSessionEvent[];
  clinic: ClinicIdentity;
  onClose?: () => void;
};

export function PTSPrintableCalendar({
  patientName,
  guardianName = "Responsável Legal",
  guardianPhone = "Não informado",
  planName = "Plano Terapêutico Singular (PTS)",
  startDate,
  validUntil,
  sessions,
  clinic,
  onClose,
}: PTSPrintableCalendarProps) {
  const currentDate = React.useMemo(() => new Date(), []);

  const monthlyGroups = React.useMemo(() => {
    const groups: Record<string, CalendarSessionEvent[]> = {};
    sessions.forEach((s) => {
      const monthKey = s.date.substring(0, 7); // YYYY-MM
      if (!groups[monthKey]) groups[monthKey] = [];
      groups[monthKey].push(s);
    });
    return groups;
  }, [sessions]);

  const monthKeys = React.useMemo(() => Object.keys(monthlyGroups).sort(), [monthlyGroups]);

  const monthPrintabilityMap = React.useMemo(() => {
    const map: Record<string, MonthPrintability> = {};
    monthKeys.forEach((key) => {
      map[key] = checkMonthPrintability(key, currentDate);
    });
    return map;
  }, [monthKeys, currentDate]);

  const [selectedFilter, setSelectedFilter] = React.useState<string>(() => {
    const firstAllowed = monthKeys.find((key) => monthPrintabilityMap[key]?.allowed);
    return firstAllowed || monthKeys[0] || "";
  });

  const handlePrint = () => {
    window.print();
  };

  const canPrintSelected = Boolean(selectedFilter) && monthPrintabilityMap[selectedFilter]?.allowed;

  React.useEffect(() => {
    if (monthKeys.length > 0 && !monthKeys.includes(selectedFilter)) {
      const firstAllowed = monthKeys.find((key) => monthPrintabilityMap[key]?.allowed);
      setSelectedFilter(firstAllowed || monthKeys[0]);
    }
  }, [monthKeys, monthPrintabilityMap, selectedFilter]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-neutral-900/80 backdrop-blur-sm p-4 sm:p-6 print:p-0 print:bg-white print:static print:inset-auto">
      <div className="max-w-4xl mx-auto mb-4 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-neutral-800/90 border border-neutral-700/80 p-3.5 rounded-xl shadow-xl">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-status-positive/20 text-status-positive border border-status-positive/30">
              Validade de 6 Meses (Reserva Recorrente)
            </span>
          </div>

          <div className="flex items-center gap-3">
            {onClose && (
              <button
                onClick={onClose}
                type="button"
                className="px-4 py-2 text-sm font-medium text-ink-faint bg-neutral-800 hover:bg-neutral-700 rounded-lg transition-colors border border-neutral-700"
              >
                Fechar Visualização
              </button>
            )}
            <button
              onClick={handlePrint}
              type="button"
              disabled={!canPrintSelected}
              className="px-5 py-2 text-sm font-semibold text-white bg-chart hover:bg-chart-strong disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-lg shadow-chart/30 transition-all flex items-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Imprimir Calendário do Mês{selectedFilter && monthPrintabilityMap[selectedFilter] ? ` — ${monthPrintabilityMap[selectedFilter].label}` : ""}
            </button>
          </div>
        </div>

        <div className="bg-status-pending-text/40 border border-status-pending/30 rounded-xl p-3.5 text-xs text-status-pending flex items-start gap-2.5 shadow-md">
          <svg className="w-4 h-4 text-status-pending-text shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <strong className="text-status-pending font-semibold block mb-0.5">Regra de Impressão com Timbre da Clínica:</strong>
            <span>
              A impressão é sempre feita <strong>um mês por vez</strong>. Selecione o mês desejado nas abas abaixo. Impressão liberada apenas para o <strong>mês corrente</strong> e para o <strong>mês seguinte (com até 10 dias de antecedência do início do próximo mês)</strong>. Meses futuros permanecem bloqueados e serão liberados automaticamente no prazo.
            </span>
          </div>
        </div>

        {monthKeys.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {monthKeys.map((key) => {
              const printability = monthPrintabilityMap[key];
              const isSelected = selectedFilter === key;

              return (
                <button
                  key={key}
                  onClick={() => setSelectedFilter(key)}
                  type="button"
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all border flex items-center gap-1.5 ${
                    isSelected
                      ? "bg-chart text-white border-chart shadow"
                      : "bg-neutral-800 text-ink-faint border-neutral-700 hover:bg-neutral-700"
                  }`}
                >
                  <span>{printability.label}</span>
                  {printability.allowed ? (
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-status-positive/20 text-status-positive border border-status-positive/30">
                      Liberado
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-status-pending/20 text-status-pending border border-status-pending/30 flex items-center gap-1">
                      <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H10m8-6V7a4 4 0 00-8 0v4M5 11h14a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2z" />
                      </svg>
                      Bloqueado
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="max-w-4xl mx-auto bg-white text-ink rounded-xl shadow-2xl p-8 print:shadow-none print:rounded-none print:p-0 print:max-w-none print:w-full">
        <div className="border-b-2 border-chart pb-6 mb-6 flex justify-between items-start">
          <div>
            <Logo variant="horizontal" height={40} className="mb-2" />
            {clinic.razaoSocial && clinic.razaoSocial !== clinic.nomeFantasia && (
              <p className="text-xs text-ink-soft font-medium">{clinic.razaoSocial}</p>
            )}
            {clinic.endereco && <p className="text-xs text-ink-soft">{clinic.endereco}</p>}
            {clinic.cnpj && <p className="text-xs text-ink-faint">CNPJ: {clinic.cnpj}</p>}
          </div>
          <div className="text-right">
            <span className="inline-block bg-teal-100 text-teal-800 text-xs font-bold px-3 py-1 rounded-md border border-teal-300 uppercase tracking-wider">
              Calendário Oficial do PTS
            </span>
            <p className="text-xs text-ink-faint mt-1">Validade: 6 Meses (Renovável)</p>
          </div>
        </div>

        <div className="bg-neutral-100 border border-neutral-200 rounded-lg p-4 mb-6 grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Paciente</span>
            <strong className="text-ink text-sm">{patientName}</strong>
          </div>
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Responsável Legal</span>
            <strong className="text-ink">{guardianName}</strong>
          </div>
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Contato Responsável</span>
            <span className="text-ink">{guardianPhone}</span>
          </div>
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Plano Terapêutico</span>
            <span className="text-ink font-medium">{planName}</span>
          </div>
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Data de Início</span>
            <span className="text-ink font-medium">{new Date(startDate).toLocaleDateString("pt-BR")}</span>
          </div>
          <div>
            <span className="text-ink-faint block uppercase text-[10px] font-bold">Validade Inicial</span>
            <span className="text-status-positive-text font-bold">{new Date(validUntil).toLocaleDateString("pt-BR")} (6 Meses)</span>
          </div>
        </div>

        <div className="bg-status-positive-soft border border-status-positive rounded-md p-3 mb-6 text-xs text-status-positive-text flex items-center gap-2">
          <svg className="w-4 h-4 text-status-positive-text shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>
            <strong>Garantia de Vaga & Grade Recorrente:</strong> Enquanto o paciente mantiver vínculo ativo (sem desistência/evasão), os dias, horários e salas descritos permanecem reservados indefinidamente.
          </span>
        </div>

        <div className="space-y-6">
          {monthKeys.length === 0 ? (
            <p className="text-center py-8 text-ink-faint text-sm">Nenhuma sessão agendada no período.</p>
          ) : (
            monthKeys.map((monthKey) => {
              const printability = monthPrintabilityMap[monthKey];
              const items = monthlyGroups[monthKey];

              if (selectedFilter !== monthKey) {
                return null;
              }

              if (!printability.allowed) {
                return (
                  <div key={monthKey} className="border border-status-pending bg-status-pending-soft/60 rounded-lg p-4 text-xs text-status-pending-text print:hidden">
                    <div className="flex items-center gap-2 font-bold text-status-pending-text mb-1">
                      <svg className="w-4 h-4 text-status-pending-text" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H10m8-6V7a4 4 0 00-8 0v4M5 11h14a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2z" />
                      </svg>
                      <span>{printability.label} — Impressão Indisponível no Momento</span>
                    </div>
                    <p className="text-ink-soft">
                      Conforme política da clínica, calendários timbrados para este período só podem ser impressos com antecedência máxima de 10 dias.
                    </p>
                    <p className="font-semibold text-status-pending-text mt-1">
                      {printability.reason}
                    </p>
                  </div>
                );
              }

              return (
                <div key={monthKey} className="break-inside-avoid">
                  <div className="bg-chart-strong text-white px-3 py-1.5 rounded-t-md text-xs font-bold uppercase tracking-wider flex justify-between items-center">
                    <span>{printability.label}</span>
                    <span className="text-[10px] bg-chart px-2 py-0.5 rounded text-chart-soft">{items.length} Sessões</span>
                  </div>

                  <table className="w-full border-collapse border border-neutral-200 text-xs">
                    <thead>
                      <tr className="bg-neutral-100 text-ink-soft font-semibold border-b border-neutral-200">
                        <th className="py-2 px-3 text-left w-28">Data</th>
                        <th className="py-2 px-3 text-left w-24">Dia da Semana</th>
                        <th className="py-2 px-3 text-left">Especialidade / Terapia</th>
                        <th className="py-2 px-3 text-left w-24">Turno / Horário</th>
                        <th className="py-2 px-3 text-left">Terapeuta</th>
                        <th className="py-2 px-3 text-left w-28">Sala</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200">
                      {items.map((session) => (
                        <tr key={session.id} className="hover:bg-neutral-100">
                          <td className="py-2 px-3 font-medium text-ink">
                            {new Date(session.date + "T00:00:00").toLocaleDateString("pt-BR")}
                          </td>
                          <td className="py-2 px-3 text-ink-soft">{session.dayOfWeek}</td>
                          <td className="py-2 px-3 font-semibold text-teal-800">{session.disciplineLabel}</td>
                          <td className="py-2 px-3 text-ink-soft">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${session.shift === "MANHA" ? "bg-status-pending-soft text-status-pending-text" : session.shift === "TARDE" ? "bg-teal-100 text-teal-800" : "bg-teal-100 text-teal-800"}`}>
                              {session.shift === "MANHA" ? "Manhã" : session.shift === "TARDE" ? "Tarde" : "Noite"} ({session.timeSlot})
                            </span>
                          </td>
                          {/* Coluna Terapeuta deve permanecer sempre em branco no Calendário Oficial do PTS impresso */}
                          <td className="py-2 px-3 text-ink"></td>
                          <td className="py-2 px-3 text-ink-soft">{session.roomName || "Sala Alocada"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-12 pt-8 border-t border-neutral-300 grid grid-cols-2 gap-8 text-center text-xs">
          <div>
            <div className="border-b border-neutral-400 mb-2 w-3/4 mx-auto"></div>
            <p className="font-semibold text-ink">{guardianName}</p>
            <p className="text-ink-faint text-[10px]">Assinatura do Responsável Legal</p>
          </div>
          <div>
            <div className="border-b border-neutral-400 mb-2 w-3/4 mx-auto"></div>
            <p className="font-semibold text-ink">Supervisão Técnica da Clínica</p>
            <p className="text-ink-faint text-[10px]">Coordenação Multidisciplinar</p>
          </div>
        </div>
      </div>
    </div>
  );
}

