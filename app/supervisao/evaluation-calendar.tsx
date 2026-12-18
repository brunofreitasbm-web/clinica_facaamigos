"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { HelpHint } from "@/components/ui/help-hint";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { closureReason, type ClinicClosure } from "@/lib/clinic-calendar-pure";
import { useToast } from "@/components/toast-provider";
import { createClient } from "@/lib/supabase/client";
import { dayIndexInWeek, timeLabel, type WeekInfo } from "./grade-data";
import {
  getEvaluationCalendarWeekAction,
  getEvaluationPoolAction,
  rejectEvaluationOfferAction,
  getEvaluatorsAvailabilityAction,
  scheduleFromPoolAction,
  suggestNearestEvaluationSlotAction,
  rescheduleEvaluationAction,
  updateEvaluationAppointmentAction,
  cancelEvaluationAppointmentAction,
  confirmEvaluationAppointmentAction,
  type TherapistAvailabilityBlock,
  type PendingConfirmationItem,
} from "./evaluation-calendar-actions";
import type { EvaluationCalendarAppointment, EvaluationPoolItem } from "@/lib/evaluation-agenda";
import { AlertTriangle, CheckCircle } from "lucide-react";
import { aguardaConfirmacao } from "@/lib/evaluation-pending-pure";
import { getEvaluationCalendarCardStyle } from "@/lib/evaluation-calendar-card-pure";
import { WEEKDAY_SHORT_MON_SAT as WEEKDAY_LABEL } from "@/lib/weekday-labels";
import { isLiveOffer } from "@/lib/evaluation-offer-badge-pure";
import { addCalendarDays, mondayOf } from "@/lib/period";
import { layoutOverlaps } from "@/lib/calendar-overlap-pure";

/**
 * Calendário semanal de 1ª avaliação — visão única, independente de onde o
 * paciente veio (WhatsApp/anamnese, PDF de convênio, presencial). Três
 * caminhos pra agendar, todos terminando no mesmo diálogo de confirmação
 * (paciente · dia · horário · avaliador · sala visíveis antes de gravar):
 * arrastar um card da fila pra grade, clicar num horário vazio da grade, ou
 * o botão "Agendar" do card (caminho de teclado). Arrastar um card já
 * agendado pra outra célula reagenda. Sem lib de calendário/DnD — grid CSS +
 * Drag and Drop nativo do HTML5 bastam pro escopo.
 *
 * Semana própria (Seg–Sáb), não reaproveita currentWeek/weekBounds de
 * grade-data.ts (que são fixos a Seg–Sex, pro grid de terapia recorrente) —
 * horário de funcionamento da clínica inclui sábado de manhã.
 */

/** Hora de fechamento por dia da semana (índice 0=Seg..5=Sáb) — Seg–Sex 19h, Sáb 12h. */
const CLOSING_HOUR_BY_DAY = [19, 19, 19, 19, 19, 12];
const DAY_START_HOUR = 8;
const GRID_END_HOUR = 19; // maior horário de fechamento da semana (Seg–Sex) — usado só pra desenhar a grade
const TOTAL_MINUTES = (GRID_END_HOUR - DAY_START_HOUR) * 60;
const ROW_MINUTES = 30;
const ROW_HEIGHT_PX = 34;
const COLUMN_HEIGHT_PX = (TOTAL_MINUTES / ROW_MINUTES) * ROW_HEIGHT_PX;
const HOUR_MARKS = Array.from({ length: GRID_END_HOUR - DAY_START_HOUR + 1 }, (_, i) => DAY_START_HOUR + i);
const EVALUATION_DURATION_MINUTES = 50;

/** Avaliação/devolutiva/reunião sempre; sessão comum só enquanto agendada (reagendar volta o status para "agendada"). */
const isEditableAppointment = (a: { origin: string; status?: string }) => a.origin !== "sessao" || a.status === "agendada";
const kindNoun = (a: { origin: string }) => (a.origin === "sessao" ? "sessão" : "avaliação");

/** Cores da legenda de avaliadores — distintas entre si e fora do verde/vermelho/âmbar usados pelo status da grade. */
// ui-exempt: paleta categórica, cada terapeuta precisa de uma matiz distinta (não cabe em token de status)
const THERAPIST_COLORS = ["#2563eb", "#9333ea", "#a16207", "#0891b2", "#ea580c", "#4f46e5", "#0d9488", "#65a30d", "#7c3aed", "#475569"];

function shortDateStr(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

function brDate(dateStr: string): string {
  return dateStr.split("-").reverse().join("/");
}

/** Semana civil (Seg–Sáb) que contém `anchorDateStr` — horário comercial inclui sábado de manhã. */
function evaluationWeek(anchorDateStr: string): WeekInfo & { rangeLabel: string } {
  const monday = mondayOf(anchorDateStr);
  const days = Array.from({ length: 6 }, (_, i) => addCalendarDays(monday, i));
  return { days, weekNumber: 0, rangeLabel: `${shortDateStr(days[0])} – ${shortDateStr(days[5])} ${days[5].slice(0, 4)}` };
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMinutes: number): string {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
}

/**
 * Janelas LIVRES (em minutos desde 00:00) dentro do expediente comercial de
 * um dia específico, a partir dos blocos de disponibilidade cadastrados do
 * avaliador (day_of_week: 0=domingo..6=sábado; dayIndex do grid: 0=Seg..5=Sáb).
 * Blocos do mesmo dia são mesclados (podem vir soltos e fora de ordem).
 */
function freeWindowsForDay(blocks: TherapistAvailabilityBlock[], dayIndex: number, businessStart: number, businessEnd: number): [number, number][] {
  const dayOfWeek = dayIndex + 1; // grid Seg=0 -> dow=1 ... Sáb=5 -> dow=6
  const dayBlocks = blocks
    .filter((b) => b.dayOfWeek === dayOfWeek)
    .map((b): [number, number] => [Math.max(businessStart, parseTimeToMinutes(b.startTime)), Math.min(businessEnd, parseTimeToMinutes(b.endTime))])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);

  const merged: [number, number][] = [];
  for (const [s, e] of dayBlocks) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/** Complemento das janelas livres dentro de [businessStart, businessEnd) — o que deve aparecer "bloqueado" na grade. */
function blockedRangesForDay(freeWindows: [number, number][], businessStart: number, businessEnd: number): [number, number][] {
  const blocked: [number, number][] = [];
  let cursor = businessStart;
  for (const [s, e] of freeWindows) {
    if (s > cursor) blocked.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (cursor < businessEnd) blocked.push([cursor, businessEnd]);
  return blocked;
}

type DragPayload =
  | { kind: "pool"; poolItemId: string }
  | { kind: "reschedule"; appointmentId: string; durationMinutes: number };

/** Prévia do bloco sob o cursor durante o arraste — verde = pode soltar, vermelho = `error`. */
type DragPreview = { dayIndex: number; time: string; durationMinutes: number; kind: DragPayload["kind"]; error: string | null };

/** Diálogo de confirmação — alimentado pelo drop, pelo clique num horário vazio ou pelo botão "Agendar". */
type SlotDialog = { itemId: string; date: string; time: string };

function ScheduleDialog({
  dialog,
  readyPool,
  weekDays,
  rooms,
  roomId,
  therapists,
  therapistId,
  error,
  pending,
  onChange,
  onRoomChange,
  onTherapistChange,
  onConfirm,
  onSuggest,
  onClose,
}: {
  dialog: SlotDialog;
  readyPool: EvaluationPoolItem[];
  weekDays: string[];
  rooms: { id: string; name: string }[];
  roomId: string;
  therapists: { id: string; name: string }[];
  /** Vazio = automático. */
  therapistId: string;
  error: string | null;
  pending: boolean;
  onChange: (next: SlotDialog) => void;
  onRoomChange: (id: string) => void;
  onTherapistChange: (id: string) => void;
  onConfirm: () => void;
  /** Preenche data e horário com o primeiro horário vago a partir de amanhã. */
  onSuggest: () => void;
  onClose: () => void;
}) {
  const dayIndex = weekDays.indexOf(dialog.date);
  const closingMinutes = CLOSING_HOUR_BY_DAY[Math.max(0, dayIndex)] * 60;
  const timeOptions = Array.from({ length: TOTAL_MINUTES / ROW_MINUTES }, (_, i) => DAY_START_HOUR * 60 + i * ROW_MINUTES)
    .filter((start) => start + EVALUATION_DURATION_MINUTES <= closingMinutes)
    .map(minutesToTime);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const fieldLabel = "text-[11px] font-semibold uppercase tracking-wide text-ink-soft";
  const selectedOffer = readyPool.find((p) => p.id === dialog.itemId)?.offer;
  const liveOffer = selectedOffer ? isLiveOffer(selectedOffer) : false;
  const recipient = readyPool.find((p) => p.id === dialog.itemId)?.recipient ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-dialog-title"
        className="w-full max-w-sm rounded-lg border border-paper-line-strong bg-white p-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="schedule-dialog-title" className="text-sm font-bold text-ink">
          Confirmar 1ª avaliação
        </h3>
        <div className="mt-3 flex flex-col gap-2.5">
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Paciente</span>
            <select autoFocus value={dialog.itemId} onChange={(e) => onChange({ ...dialog, itemId: e.target.value })} className="input text-xs">
              {readyPool.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.patientName}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={fieldLabel}>Dia</span>
              <select value={dialog.date} onChange={(e) => onChange({ ...dialog, date: e.target.value })} className="input text-xs">
                {weekDays.map((d, i) => (
                  <option key={d} value={d}>
                    {WEEKDAY_LABEL[i]} {brDate(d).slice(0, 5)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={fieldLabel}>Horário</span>
              <select value={dialog.time} onChange={(e) => onChange({ ...dialog, time: e.target.value })} className="input text-xs">
                {!timeOptions.includes(dialog.time) && <option value={dialog.time}>{dialog.time}</option>}
                {timeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            onClick={onSuggest}
            disabled={pending}
            className="btn text-xs font-semibold disabled:opacity-50"
            title="Primeiro horário vago a partir de amanhã"
          >
            Sugerir data mais próxima
          </button>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Sala</span>
            <select value={roomId} onChange={(e) => onRoomChange(e.target.value)} className="input text-xs">
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Terapeuta</span>
            <select value={therapistId} onChange={(e) => onTherapistChange(e.target.value)} className="input text-xs">
              <option value="">Automático (livre, com menos avaliações na semana)</option>
              {therapists.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[11px] text-ink-faint">Duração: {EVALUATION_DURATION_MINUTES} min</p>
          {recipient ? (
            <p className="text-[11px] text-ink-soft">
              <span className="font-semibold">Aviso por WhatsApp:</span> {recipient.name ?? "Responsável"} · {recipient.phone}. Sai ao confirmar.
            </p>
          ) : (
            <p role="alert" className="rounded-md border border-status-pending bg-status-pending-soft px-2 py-1.5 text-[11px] font-semibold text-status-pending-text">
              Sem telefone do responsável: a confirmação não será enviada. Avise a família manualmente.
            </p>
          )}
          {liveOffer && (
            <p role="alert" className="rounded-md border border-status-pending bg-status-pending-soft px-2 py-1.5 text-[11px] font-semibold text-status-pending-text">
              O responsável está no fluxo automático do WhatsApp. Agendar manualmente cancela esse fluxo.
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs font-semibold text-status-negative-text">
              {error}
            </p>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn text-xs">
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!!error || pending}
            className="btn text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: "var(--color-accent)", color: "var(--color-bg)" }}
          >
            {pending ? "Agendando…" : "Agendar"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Duração do card em minutos: sessão comum mantém a própria; avaliação usa o padrão. */
function appointmentDuration(a: { origin: string; startsAt: string; endsAt: string }): number {
  if (a.origin !== "sessao") return EVALUATION_DURATION_MINUTES;
  return Math.max(30, Math.round((new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60_000));
}

function EditAppointmentDialog({
  appointment,
  rooms,
  pending,
  onSave,
  onCancelAppointment,
  onConfirmProvisional,
  onRejectOffer,
  onClose,
}: {
  appointment: EvaluationCalendarAppointment;
  rooms: { id: string; name: string }[];
  pending: boolean;
  onSave: (date: string, time: string, roomId: string) => Promise<void>;
  onCancelAppointment: () => Promise<void>;
  onConfirmProvisional?: () => Promise<void>;
  /** Só quando o horário veio da oferta automática: recusa, libera a vaga e reenvia as opções ao responsável. */
  onRejectOffer?: () => Promise<void>;
  onClose: () => void;
}) {
  const initialDate = useMemo(() => {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: CLINIC_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(appointment.startsAt));
  }, [appointment.startsAt]);

  const initialTime = useMemo(() => {
    return timeLabel(appointment.startsAt, CLINIC_TIMEZONE);
  }, [appointment.startsAt]);

  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [roomId, setRoomId] = useState(appointment.roomId || rooms[0]?.id || "");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const timeOptions = useMemo(() => {
    const list: string[] = [];
    for (let h = DAY_START_HOUR; h <= GRID_END_HOUR; h++) {
      list.push(`${String(h).padStart(2, "0")}:00`);
      if (h < GRID_END_HOUR) list.push(`${String(h).padStart(2, "0")}:30`);
    }
    return list;
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const fieldLabel = "text-[11px] font-semibold uppercase tracking-wide text-ink-soft";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-dialog-title"
        className="w-full max-w-md rounded-lg border border-paper-line-strong bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-paper-line pb-3">
          <div>
            <h3 id="edit-dialog-title" className="text-sm font-bold text-ink">
              {appointment.origin === "sessao" ? "Editar sessão" : "Editar 1ª Avaliação"}
            </h3>
            <p className="text-xs font-semibold text-chart">{appointment.patientName}</p>
          </div>
          <button /* ui-exempt: ícone compacto dentro do cabeçalho do calendário */
            type="button"
            onClick={onClose}
            className="rounded p-1 text-ink-soft hover:bg-paper hover:text-ink"
            aria-label="Fechar"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className={fieldLabel}>Data</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input text-xs"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className={fieldLabel}>Horário de início</span>
              <select value={time} onChange={(e) => setTime(e.target.value)} className="input text-xs">
                {!timeOptions.includes(time) && <option value={time}>{time}</option>}
                {timeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="text-xs text-ink-soft">
            <span className={fieldLabel}>{appointment.origin === "sessao" ? "Terapeuta" : "Avaliador"}</span> {appointment.therapistName}
          </p>

          <label className="flex flex-col gap-1">
            <span className={fieldLabel}>Sala de atendimento</span>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="input text-xs">
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>

          <p className="text-[11px] text-ink-faint">
            Término previsto {minutesToTime(parseTimeToMinutes(time) + appointmentDuration(appointment))}
          </p>
        </div>

        {aguardaConfirmacao(appointment) && onConfirmProvisional && (
          <div className="mt-4 rounded-lg border-2 border-status-pending bg-status-pending-soft/90 p-3.5 shadow-xs">
            <div className="flex items-center gap-2.5 text-status-pending-text">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-status-pending-text text-sm font-bold text-white shadow-xs">
                ⚡
              </span>
              <div>
                <p className="text-xs font-bold text-status-pending-text">Horário escolhido pela família via WhatsApp</p>
                <p className="text-[11px] text-status-pending-text">Aguardando sua confirmação para finalizar o agendamento.</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              {appointment.offerId && onRejectOffer && (
                <button
                  type="button"
                  onClick={onRejectOffer}
                  disabled={pending}
                  className="btn text-xs font-semibold disabled:opacity-50"
                  title="Libera esta vaga e envia novas opções de horário ao responsável"
                >
                  Recusar e reofertar
                </button>
              )}
              <button
                type="button"
                onClick={onConfirmProvisional}
                disabled={pending}
                className="btn flex items-center gap-1.5 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50 bg-status-positive-text hover:opacity-90"
              >
                <CheckCircle className="h-4 w-4" />
                {pending ? "Confirmando e enviando..." : "Confirmar e Enviar WhatsApp"}
              </button>
            </div>
            <p className="mt-1 text-right text-[11px] text-ink-soft">
              Confirma o agendamento e envia as orientações ao WhatsApp do responsável.
            </p>
          </div>
        )}

        {confirmCancel ? (
          <div className="mt-4 rounded-md border border-status-negative-text/30 bg-status-negative-soft/40 p-3">
            <p className="text-xs font-semibold text-status-negative-text">
              {appointment.origin === "sessao"
                ? `Deseja desmarcar esta sessão de ${appointment.patientName}?`
                : `Deseja desmarcar esta avaliação e retornar ${appointment.patientName} para a lista de pacientes aguardando agendamento?`}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                disabled={pending}
                className="btn text-xs"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={onCancelAppointment}
                disabled={pending}
                className="btn text-xs font-semibold text-white bg-status-negative-text hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "Desmarcando…" : `Sim, desmarcar ${kindNoun(appointment)}`}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex items-center justify-between border-t border-paper-line pt-3">
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              disabled={pending}
              className="btn btn-link text-status-negative-text disabled:opacity-50"
            >
              {appointment.origin === "sessao" ? "Desmarcar sessão" : "Desmarcar / Voltar para fila"}
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} disabled={pending} className="btn text-xs">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => onSave(date, time, roomId)}
                disabled={pending || !date || !time || !roomId}
                className="btn text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                style={{ background: "var(--color-accent)", color: "var(--color-bg)" }}
              >
                {pending ? "Salvando…" : "Salvar alterações"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Dados do servidor já usados por uma montagem: ao remontar (troca de aba) eles podem estar velhos.
const usedServerPools = new WeakSet<EvaluationPoolItem[]>();

export function EvaluationCalendar({
  pool: initialPool,
  pendingConfirmations: initialPendingConfirmations,
  therapists,
  rooms,
  focusDate,
}: {
  pool: EvaluationPoolItem[];
  pendingConfirmations: PendingConfirmationItem[];
  therapists: { id: string; name: string }[];
  rooms: { id: string; name: string; isEvaluationRoom?: boolean }[];
  /** Vindo da busca: leva o calendário para a semana dessa data (AAAA-MM-DD). */
  focusDate?: string | null;
}) {
  const [weekAnchor, setWeekAnchor] = useState(() => focusDate ?? todayInTimeZone(CLINIC_TIMEZONE));
  useEffect(() => {
    if (focusDate) setWeekAnchor(focusDate);
  }, [focusDate]);
  const [appointments, setAppointments] = useState<EvaluationCalendarAppointment[]>([]);
  // Fechamentos cadastrados (clinic_closures) da semana visível; feriados
  // nacionais vêm de lib/clinic-calendar-pure, sem ida ao banco.
  const [closures, setClosures] = useState<ClinicClosure[]>([]);
  const [pool, setPool] = useState(initialPool);
  // Cards que o responsável acabou de escolher (aguardando OK): piscam por 2 min.
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const [pendingConfirmations, setPendingConfirmations] = useState<PendingConfirmationItem[]>(() =>
    usedServerPools.has(initialPool) ? [] : initialPendingConfirmations,
  );
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  // Sala do NOVO agendamento: escolhida no diálogo de confirmação, já na sala de avaliação.
  const [roomId, setRoomId] = useState(() => (rooms.find((r) => r.isEvaluationRoom) ?? rooms[0])?.id ?? "");
  // Terapeuta do NOVO agendamento: vazio = o sistema escolhe; a supervisora nunca vira terapeuta por engano.
  const [therapistId, setTherapistId] = useState("");
  // Filtro da agenda: salas marcadas aparecem de forma acumulada (todas ao abrir).
  const [visibleRoomIds, setVisibleRoomIds] = useState<Set<string>>(() => new Set(rooms.map((r) => r.id)));
  const toggleRoom = (id: string) =>
    setVisibleRoomIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // União das janelas de todos os avaliadores.
  const [availabilityBlocks, setAvailabilityBlocks] = useState<TherapistAvailabilityBlock[]>([]);
  // dataTransfer.getData() não é legível no dragover (só no drop) — o
  // payload fica num ref pra prévia saber a duração e o tipo do arraste.
  const dragPayloadRef = useRef<DragPayload | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [slotDialog, setSlotDialog] = useState<SlotDialog | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<EvaluationCalendarAppointment | null>(null);
  const [pendingEdit, setPendingEdit] = useState(false);
  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const week = useMemo(() => evaluationWeek(weekAnchor), [weekAnchor]);
  const bounds = useMemo(() => ({ start: week.days[0], end: addCalendarDays(week.days[5], 1) }), [week]);

  // Sem avaliador cadastrado, a grade não tem destino válido pra receber um
  // agendamento — em vez de deixar o usuário arrastar/clicar em slots vazios
  // e só descobrir o erro depois do drop, a interação fica bloqueada e o
  // aviso aparece antes, com CTA direto pra cadastrar disponibilidade.
  const hasEvaluators = therapists.length > 0;

  async function fetchWeek(silent = false) {
    if (!silent) setLoading(true);
    const res = await getEvaluationCalendarWeekAction(bounds.start);
    if (res.success) {
      setAppointments(res.appointments);
      setClosures(res.closures);
    }
    if (!silent) setLoading(false);
  }

  async function fetchPool() {
    const res = await getEvaluationPoolAction();
    if (res.success) {
      setPool(res.pool);
      if ("pendingConfirmations" in res && res.pendingConfirmations) {
        setPendingConfirmations(res.pendingConfirmations);
      }
    }
  }

  // Tempo real: o responsável escolhe o horário no WhatsApp e a agenda reage
  // sem recarregar. Escuta a oferta (evaluation_offers) e os agendamentos de
  // avaliação; com a aba aberta o poll de 60s e o retorno à aba cobrem uma
  // assinatura que caiu (mesmo desenho de app/recepcao/chegadas/chegadas-list.tsx).
  const refreshRef = useRef<() => void>(() => {});
  // Atualizado a cada render (a closure enxerga a semana atual) — fora do corpo
  // do render pra não escrever em ref durante ele.
  useEffect(() => {
    refreshRef.current = () => {
      void fetchWeek(true);
      void fetchPool();
    };
  });
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefresh = () => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      refreshRef.current();
    }, 1500);
  };

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("evaluation-offers-agenda")
      .on("postgres_changes", { event: "*", schema: "public", table: "evaluation_offers" }, (payload) => {
        const next = payload.new as { status?: string; appointment_id?: string | null } | undefined;
        if (payload.eventType === "UPDATE" && next?.status === "aguardando_supervisor" && next.appointment_id) {
          const appointmentId = next.appointment_id;
          setFlashIds((prev) => new Set(prev).add(appointmentId));
          setTimeout(
            () =>
              setFlashIds((prev) => {
                const copy = new Set(prev);
                copy.delete(appointmentId);
                return copy;
              }),
            120_000,
          );
          toast("Um responsável escolheu o horário pelo WhatsApp — confira o card piscando na agenda e confirme.", "info");
        }
        scheduleRefresh();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, () => scheduleRefresh())
      .subscribe();

    const interval = setInterval(() => {
      if (!document.hidden) refreshRef.current();
    }, 60_000);
    const onVisibility = () => {
      if (!document.hidden) refreshRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      fetchWeek();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds.start]);

  useEffect(() => {
    let cancelled = false;
    getEvaluatorsAvailabilityAction().then((res) => {
      if (cancelled) return;
      setAvailabilityBlocks(res.success ? res.blocks : []);
    });
    if (usedServerPools.has(initialPool)) void fetchPool();
    else usedServerPools.add(initialPool);
    return () => {
      cancelled = true;
    };
  }, []);

  // Legenda: avaliadores cadastrados + quem aparece na semana (ex.: avaliador sem disponibilidade),
  // ordenados por nome pra cor de cada um não mudar ao navegar entre semanas.
  const legendTherapists = useMemo(() => {
    const byId = new Map<string, string>();
    for (const t of therapists) byId.set(t.id, t.name);
    for (const a of appointments) if (!byId.has(a.therapistId)) byId.set(a.therapistId, a.therapistName);
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((t, i) => ({ ...t, color: THERAPIST_COLORS[i % THERAPIST_COLORS.length] }));
  }, [therapists, appointments]);
  const therapistColor = (id: string) => legendTherapists.find((t) => t.id === id)?.color ?? "var(--color-neutral-600)";

  // Sem sala (roomId vazio) nunca some: não há checkbox para ela.
  const shownAppointments = useMemo(
    () => appointments.filter((a) => !a.roomId || visibleRoomIds.has(a.roomId)),
    [appointments, visibleRoomIds],
  );
  const showRoomName = visibleRoomIds.size > 1;
  const readyPool = pool.filter((p) => p.ready);
  // Com oferta viva o responsável é quem agenda (WhatsApp): o card vira só acompanhamento
  // e sai do agendamento manual (botão, arrastar, clique na grade) até a oferta ser assumida.
  const hasLiveOffer = (p: EvaluationPoolItem) => Boolean(p.offer && isLiveOffer(p.offer));
  const schedulablePool = readyPool.filter((p) => !hasLiveOffer(p));

  // Avaliador sem bloco cadastrado não atende (allocateEvaluator ignora): a
  // grade pinta como livre só a união das janelas cadastradas.
  const hasAvailabilityConfigured = availabilityBlocks.length > 0;
  const blockedRangesByDay = useMemo(() => {
    if (!hasAvailabilityConfigured) return [] as [number, number][][];
    return week.days.map((_, dayIndex) => {
      const businessStart = DAY_START_HOUR * 60;
      const businessEnd = CLOSING_HOUR_BY_DAY[dayIndex] * 60;
      const free = freeWindowsForDay(availabilityBlocks, dayIndex, businessStart, businessEnd);
      return blockedRangesForDay(free, businessStart, businessEnd);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availabilityBlocks, hasAvailabilityConfigured, week.days.length]);

  function computeTimeFromOffsetY(offsetY: number): string {
    const rawMinutes = (offsetY / ROW_HEIGHT_PX) * ROW_MINUTES;
    // floor = o slot sob o cursor. Com round, 08:00 só valia nos 14px de cima da
    // grade (a borda, onde o cursor quase nunca cai) e 08:30 "roubava" a faixa.
    const snapped = Math.max(0, Math.min(TOTAL_MINUTES - ROW_MINUTES, Math.floor(rawMinutes / ROW_MINUTES) * ROW_MINUTES));
    return minutesToTime(DAY_START_HOUR * 60 + snapped);
  }

  /**
   * Mesma regra pra prévia do arraste, clique na grade e diálogo — o erro
   * aparece ANTES de soltar/confirmar, não depois. Disponibilidade do
   * avaliador só vale pra novo agendamento: reagendar mantém o terapeuta
   * original do compromisso, que pode não ser o selecionado agora.
   */
  function validateSlot(dayIndex: number, time: string, kind: DragPayload["kind"], durationMinutes: number): string | null {
    if (dayIndex < 0) return "Escolha um dia da semana visível.";
    const startMinutes = parseTimeToMinutes(time);
    const endMinutes = startMinutes + durationMinutes;
    const calendarClosed = closureReason(week.days[dayIndex], startMinutes, endMinutes, closures);
    if (calendarClosed) return `Clínica fechada: ${calendarClosed.label}.`;
    const closingHour = CLOSING_HOUR_BY_DAY[dayIndex];
    if (endMinutes > closingHour * 60) {
      return dayIndex === 5
        ? "Sábado o atendimento vai só até 12h — escolha um horário que termine até lá."
        : `Fora do horário de atendimento — encerra às ${closingHour}h.`;
    }
    if (kind === "pool" && hasAvailabilityConfigured) {
      const isBlocked = blockedRangesByDay[dayIndex]?.some(([s, e]) => startMinutes < e && endMinutes > s);
      if (isBlocked) return "Nenhum avaliador atende nesse horário (fora da disponibilidade cadastrada).";
    }
    return null;
  }

  function clearDrag() {
    dragPayloadRef.current = null;
    setDragPreview(null);
  }

  function updatePreview(dayIndex: number, offsetY: number) {
    const payload = dragPayloadRef.current;
    if (!payload) return;
    const time = computeTimeFromOffsetY(offsetY);
    const durationMinutes = payload.kind === "reschedule" ? payload.durationMinutes : EVALUATION_DURATION_MINUTES;
    // dragover dispara dezenas de vezes por segundo — só re-renderiza quando o slot muda.
    setDragPreview((prev) =>
      prev && prev.dayIndex === dayIndex && prev.time === time
        ? prev
        : { dayIndex, time, durationMinutes, kind: payload.kind, error: validateSlot(dayIndex, time, payload.kind, durationMinutes) },
    );
  }

  /**
   * `previous` presente = reagendamento reversível: o toast ganha "Desfazer",
   * que volta pro dia/horário original sem pedir confirmação a cada arraste.
   * O desfazer em si não passa `previous` — não encadeia desfazer de desfazer.
   */
  async function performReschedule(
    appointmentId: string,
    date: string,
    time: string,
    durationMinutes: number,
    previous?: { date: string; time: string },
  ) {
    const res = await rescheduleEvaluationAction(appointmentId, date, time, durationMinutes);
    if (!res.success) {
      toast(res.error, "error");
      return;
    }
    await fetchWeek();
    const undo = previous
      ? () => {
          void performReschedule(appointmentId, previous.date, previous.time, durationMinutes);
        }
      : undefined;
    if (res.requiresFamilyNotice) {
      toast("Reagendamento feito — avise o responsável pelo WhatsApp, isso não é enviado automaticamente.", "info", undo, 10000);
    } else {
      toast(previous ? "Agendamento reagendado." : "Reagendamento desfeito.", "success", undo, 8000);
    }
  }

  async function handleDrop(dayIndex: number, offsetY: number, payload: DragPayload) {
    const date = week.days[dayIndex];
    const time = computeTimeFromOffsetY(offsetY);
    const durationMinutes = payload.kind === "reschedule" ? payload.durationMinutes : EVALUATION_DURATION_MINUTES;
    const error = validateSlot(dayIndex, time, payload.kind, durationMinutes);
    if (error) {
      toast(error, "error");
      return;
    }

    if (payload.kind === "pool") {
      // Soltar não grava: abre a confirmação com avaliador e sala à vista —
      // antes o par vinha escondido dos selects do topo (sala = 1ª da lista).
      setSlotDialog({ itemId: payload.poolItemId, date, time });
      return;
    }

    const appointment = appointments.find((a) => a.id === payload.appointmentId);
    if (!appointment) return;
    // Sem confirmação prévia: arrastar um card já marcado grava direto e o
    // toast oferece "Desfazer" (padrão Gmail/Google Calendar) — atrito zero
    // no caso comum, reversão de um clique no erro.
    const previousDayIndex = dayIndexInWeek(appointment.startsAt, week, CLINIC_TIMEZONE);
    if (previousDayIndex < 0) {
      await performReschedule(payload.appointmentId, date, time, payload.durationMinutes);
      return;
    }
    await performReschedule(payload.appointmentId, date, time, payload.durationMinutes, {
      date: week.days[previousDayIndex],
      time: timeLabel(appointment.startsAt, CLINIC_TIMEZONE),
    });
  }

  function handleGridClick(dayIndex: number, offsetY: number) {
    if (!hasEvaluators) return;
    if (schedulablePool.length === 0) {
      toast(
        readyPool.length > 0
          ? "Os pacientes prontos estão no agendamento automático pelo WhatsApp: o responsável escolhe o horário."
          : "Nenhum paciente pronto para agendar na fila.",
        "info",
      );
      return;
    }
    const time = computeTimeFromOffsetY(offsetY);
    const error = validateSlot(dayIndex, time, "pool", EVALUATION_DURATION_MINUTES);
    if (error) {
      toast(error, "error");
      return;
    }
    setSlotDialog({ itemId: schedulablePool[0].id, date: week.days[dayIndex], time });
  }

  /**
   * Regra da data mais próxima: preenche o diálogo com o primeiro horário vago
   * a partir de amanhã. Muda a semana exibida se a data cair
   * em outra semana (o seletor de data só lista a semana visível). Quando
   * `silent`, uma falha não incomoda: o diálogo segue com o padrão de sempre.
   */
  async function applyNearestSuggestion(silent: boolean) {
    const res = await suggestNearestEvaluationSlotAction();
    if (!res.success) {
      if (!silent) toast(res.error, "info");
      return;
    }
    setWeekAnchor(res.date);
    setSlotDialog((prev) => (prev ? { ...prev, date: res.date, time: res.time } : prev));
    if (!silent) toast(`Sugestão: ${res.label}.`, "success");
  }

  const dialogError = slotDialog
    ? !slotDialog.itemId
      ? "Escolha o paciente."
      : !roomId
        ? "Selecione a sala."
        : validateSlot(week.days.indexOf(slotDialog.date), slotDialog.time, "pool", EVALUATION_DURATION_MINUTES)
    : null;

  async function confirmSchedule() {
    if (!slotDialog || dialogError) return;
    const item = pool.find((p) => p.id === slotDialog.itemId);
    if (!item) return;
    setScheduling(true);
    const res = await scheduleFromPoolAction(item.bookInput, roomId, slotDialog.date, slotDialog.time, therapistId);
    setScheduling(false);
    if (!res.success) {
      toast(res.error, "error");
      return;
    }
    if (res.warning) {
      toast(`${item.patientName} agendado(a), mas o responsável NÃO foi avisado: ${res.warning} Avise pelo WhatsApp.`, "error", undefined, 10000);
    } else {
      toast(`${item.patientName} agendado(a) para ${brDate(slotDialog.date)} às ${slotDialog.time}.`, "success");
    }
    setSlotDialog(null);
    setTherapistId("");
    await Promise.all([fetchWeek(), fetchPool()]);
  }

  const weekNavButton = "h-8 rounded-md border border-paper-line-strong px-2.5 text-sm font-semibold text-ink-soft hover:bg-paper";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Semana anterior" onClick={() => setWeekAnchor((d) => addCalendarDays(d, -7))} className={weekNavButton}>
            ‹
          </button>
          <button
            type="button"
            onClick={() => setWeekAnchor(today)}
            disabled={week.days.includes(today)}
            className={`${weekNavButton} text-xs disabled:cursor-default disabled:opacity-50`}
          >
            Hoje
          </button>
          <button type="button" aria-label="Próxima semana" onClick={() => setWeekAnchor((d) => addCalendarDays(d, 7))} className={weekNavButton}>
            ›
          </button>
          <span className="ml-1 text-sm font-bold text-ink">{week.rangeLabel}</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <legend className="sr-only">Salas exibidas na agenda</legend>
            <span aria-hidden className="text-xs font-medium uppercase tracking-wide text-ink-soft">
              Salas
            </span>
            {rooms.map((r) => (
              <label key={r.id} className="flex min-h-8 cursor-pointer items-center gap-1.5 text-xs font-medium text-ink">
                <input
                  type="checkbox"
                  checked={visibleRoomIds.has(r.id)}
                  onChange={() => toggleRoom(r.id)}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {r.name}
              </label>
            ))}
          </fieldset>
          {hasEvaluators ? (
            <Link href="/supervisao/disponibilidade" className="text-xs font-semibold text-accent underline underline-offset-2 hover:no-underline">
              Disponibilidade do avaliador
            </Link>
          ) : null}
        </div>
      </div>

      {!hasEvaluators && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
          style={{ background: "var(--status-falta-bg)", borderColor: "var(--color-status-negative-text)" }}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={18} aria-hidden style={{ color: "var(--color-status-negative-text)" }} className="mt-0.5 shrink-0" />
            <p className="text-xs font-semibold" style={{ color: "var(--color-status-negative-text)" }}>
              Nenhum terapeuta avaliador disponível para esta data. Cadastre ou vincule a disponibilidade de um profissional para liberar a agenda.
            </p>
          </div>
          <Link
            href="/supervisao/disponibilidade"
            className="btn shrink-0 text-xs font-semibold"
            style={{ background: "var(--color-status-negative-text)", color: "#fff" }}
          >
            Disponibilidade do avaliador
          </Link>
        </div>
      )}

      {hasEvaluators && (
        <div className="flex items-center gap-1 text-[11px] text-ink-faint">
          {!hasAvailabilityConfigured && <p>Avaliador sem disponibilidade cadastrada — vale só o horário comercial.</p>}
          <HelpHint
            label="Como ler a grade"
            text={`${
              hasAvailabilityConfigured
                ? "Verde é horário em que algum avaliador atende; vermelho é fora do expediente ou fechado. "
                : ""
            }Clique num horário vazio ou arraste um paciente: o sistema escolhe o avaliador.`}
          />
        </div>
      )}

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft" aria-label="Legenda da agenda">
        <li className="flex items-center gap-1.5 font-medium text-ink">
          <span aria-hidden className="h-3 w-3 rounded-sm border" style={{ background: "var(--color-paper)", borderColor: "var(--color-neutral-600)" }} />
          Anamnese
        </li>
        <li className="flex items-center gap-1.5 font-medium text-ink">
          <span aria-hidden className="h-3 w-3 rounded-sm border" style={{ background: "var(--color-accent-2-100)", borderColor: "var(--color-accent-2-700)" }} />
          Devolutiva
        </li>
        <li className="flex items-center gap-1.5 font-medium text-ink">
          <span aria-hidden className="h-3 w-3 rounded-sm border" style={{ background: "var(--color-bg)", borderColor: "var(--color-paper-line-strong)" }} />
          Sessão
        </li>
        {legendTherapists.length > 0 && <li aria-hidden className="text-ink-faint">·</li>}
        {legendTherapists.map((t) => (
          <li key={t.id} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
            {t.name}
          </li>
        ))}
      </ul>

      {pendingConfirmations.length > 0 && (
        <div className="rounded-xl border-2 border-status-pending bg-status-pending-soft p-4 shadow-sm animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-status-pending-text text-lg text-white shadow-xs animate-bounce">
                ⚡
              </span>
              <div>
                <h4 className="text-sm font-bold text-status-pending-text flex items-center gap-2">
                  {pendingConfirmations.length === 1
                    ? "1 agendamento escolhido pela família aguardando confirmação"
                    : `${pendingConfirmations.length} agendamentos escolhidos pela família aguardando confirmação`}
                  <span className="rounded-full bg-status-pending-soft px-2 py-0.5 text-[10px] font-extrabold text-status-pending-text uppercase tracking-wider">
                    Ação Necessária
                  </span>
                </h4>
              </div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2.5 border-t border-status-pending">
            {pendingConfirmations.map((p) => {
              const dt = new Date(p.startsAt);
              const dateFormatted = dt.toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE, weekday: "short", day: "2-digit", month: "2-digit" });
              const timeFormatted = timeLabel(p.startsAt, CLINIC_TIMEZONE);
              return (
                <div
                  key={p.appointmentId}
                  className="flex items-center justify-between gap-3 rounded-lg border-2 border-status-pending bg-white p-3 shadow-xs hover:border-status-pending hover:shadow-sm transition-all"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-bold text-ink">{p.patientName}</p>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                        style={
                          p.isPatientFeedback
                            ? { background: "var(--color-accent-2-100)", color: "var(--color-accent-2-700)" }
                            : { background: "var(--color-paper)", color: "var(--color-ink)" }
                        }
                      >
                        {p.isPatientFeedback ? "Devolutiva" : "Anamnese"}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-status-pending-text">
                      📅 {dateFormatted} às {timeFormatted}
                    </p>
                    <p className="truncate text-[10px] text-ink-faint">
                      👤 {p.therapistName} · {p.roomName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pendingEdit}
                    onClick={async () => {
                      setPendingEdit(true);
                      const res = await confirmEvaluationAppointmentAction(p.appointmentId);
                      setPendingEdit(false);
                      if (!res.success) {
                        toast(res.error, "error");
                        return;
                      }
                      if (res.warning) {
                        toast(`Agendamento de ${p.patientName} confirmado, mas atenção: ${res.warning}`, "info");
                      } else {
                        toast(`Agendamento de ${p.patientName} confirmado! Notificação enviada por WhatsApp ao responsável.`, "success");
                      }
                      await Promise.all([fetchWeek(), fetchPool()]);
                    }}
                    className="btn shrink-0 flex items-center gap-1.5 text-xs font-bold text-white shadow-xs bg-status-pending-text hover:opacity-90 disabled:opacity-50"
                    title="Confirma o agendamento e envia as orientações por WhatsApp"
                  >
                    <CheckCircle className="h-4 w-4" />
                    Confirmar
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex gap-4">

        <div className={`relative flex-1 overflow-x-auto ${hasEvaluators ? "" : "pointer-events-none opacity-50"}`} aria-disabled={!hasEvaluators}>
          {!hasEvaluators && !loading && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center pt-10">
              <p className="rounded-md border border-paper-line-strong bg-white px-3 py-2 text-xs font-semibold text-ink-soft shadow-sm">
                Agenda bloqueada até cadastrar um avaliador
              </p>
            </div>
          )}
          {/* Carregamento por cima da grade, sem desmontá-la — evita o salto de layout a cada troca de semana. */}
          {loading && (
            <div className="pointer-events-none absolute inset-x-0 top-8 z-20 flex justify-center">
              <p className="rounded-md border border-paper-line-strong bg-white px-3 py-1.5 text-xs text-ink-faint shadow-sm">Carregando semana…</p>
            </div>
          )}
          <div className={`flex transition-opacity ${loading ? "opacity-60" : ""}`} style={{ minWidth: 760 }}>
            <div className="w-14 shrink-0 pt-6">
              {HOUR_MARKS.map((h) => (
                <div key={h} style={{ height: ROW_HEIGHT_PX * (60 / ROW_MINUTES) }} className="text-right text-[11px] text-ink-faint">
                  {String(h).padStart(2, "0")}:00
                </div>
              ))}
            </div>
            {week.days.map((day, dayIndex) => {
              const dayAppointments = shownAppointments.filter((a) => dayIndexInWeek(a.startsAt, week, CLINIC_TIMEZONE) === dayIndex);
              const dayLayout = layoutOverlaps(
                dayAppointments.map((a) => {
                  const start = parseTimeToMinutes(timeLabel(a.startsAt, CLINIC_TIMEZONE));
                  const dur = Math.max(30, (new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60_000);
                  return { id: a.id, start, end: start + dur };
                }),
              );
              const closingHour = CLOSING_HOUR_BY_DAY[dayIndex];
              const closedFromMinutes = (closingHour - DAY_START_HOUR) * 60;
              const closedTop = (closedFromMinutes / ROW_MINUTES) * ROW_HEIGHT_PX;
              const closedHeight = COLUMN_HEIGHT_PX - closedTop;
              const preview = dragPreview?.dayIndex === dayIndex ? dragPreview : null;
              // Dia inteiro fechado (feriado nacional ou fechamento sem janela de horário).
              const dayClosed = closureReason(day, 0, 24 * 60, closures);
              return (
                <div key={day} className="flex-1 border-l border-paper-line pl-1">
                  <div className="flex flex-col items-center pb-1 leading-tight">
                    <span className="text-[10px] font-bold uppercase text-ink-soft">{WEEKDAY_LABEL[dayIndex]}</span>
                    <span
                      title={brDate(day)}
                      aria-current={day === today ? "date" : undefined}
                      className="flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums text-ink"
                      style={day === today ? { background: "var(--color-accent)", color: "var(--color-bg)" } : undefined}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {dayClosed && (
                      <span className="mt-0.5 max-w-full truncate px-1 text-[9px] font-semibold text-status-negative-text" title={dayClosed.label}>
                        {dayClosed.label}
                      </span>
                    )}
                  </div>
                  <div
                    className={`relative rounded-md ${hasAvailabilityConfigured ? "" : "bg-paper"} ${hasEvaluators ? "cursor-pointer" : ""}`}
                    style={{
                      height: COLUMN_HEIGHT_PX,
                      background: hasAvailabilityConfigured ? "var(--status-confirmada-bg)" : undefined,
                    }}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("[data-appointment]")) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      handleGridClick(dayIndex, e.clientY - rect.top);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      updatePreview(dayIndex, e.clientY - rect.top);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setDragPreview((p) => (p?.dayIndex === dayIndex ? null : p));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      clearDrag();
                      const raw = e.dataTransfer.getData("application/json");
                      if (!raw) return;
                      const payload = JSON.parse(raw) as DragPayload;
                      const rect = e.currentTarget.getBoundingClientRect();
                      handleDrop(dayIndex, e.clientY - rect.top, payload);
                    }}
                  >
                    {Array.from({ length: TOTAL_MINUTES / 60 }, (_, i) => (
                      <div key={i} className="border-t border-paper-line" style={{ height: ROW_HEIGHT_PX * (60 / ROW_MINUTES) }} />
                    ))}
                    {dayClosed && (
                      <div
                        className="pointer-events-none absolute inset-0 z-[1] flex items-start justify-center rounded-md pt-2 text-center text-[10px] font-semibold"
                        style={{
                          background:
                            "repeating-linear-gradient(135deg, var(--status-falta-bg) 0 8px, transparent 8px 16px)",
                          color: "var(--color-status-negative-text)",
                        }}
                      >
                        {dayClosed.label}
                      </div>
                    )}
                    {closedHeight > 0 && (
                      <div
                        className="pointer-events-none absolute left-0 right-0 flex items-start justify-center rounded-b-md pt-1 text-[10px] font-semibold"
                        style={{
                          top: closedTop,
                          height: closedHeight,
                          background: "var(--status-falta-bg)",
                          color: "var(--color-status-negative-text)",
                        }}
                      >
                        Fechado
                      </div>
                    )}
                    {hasAvailabilityConfigured &&
                      blockedRangesByDay[dayIndex]?.map(([startMin, endMin], i) => {
                        const top = ((startMin - DAY_START_HOUR * 60) / ROW_MINUTES) * ROW_HEIGHT_PX;
                        const height = ((endMin - startMin) / ROW_MINUTES) * ROW_HEIGHT_PX;
                        return (
                          <div
                            key={i}
                            className="pointer-events-none absolute left-0 right-0 flex items-start justify-center pt-1 text-[10px] font-semibold"
                            style={{
                              top,
                              height,
                              background: "var(--status-falta-bg)",
                              color: "var(--color-status-negative-text)",
                            }}
                          >
                            {height > 20 ? "Fora da disponibilidade" : ""}
                          </div>
                        );
                      })}
                    {dayAppointments.map((a) => {
                      const startMinutes = parseTimeToMinutes(timeLabel(a.startsAt, CLINIC_TIMEZONE)) - DAY_START_HOUR * 60;
                      const durationMinutes = Math.max(30, (new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60_000);
                      const top = (startMinutes / ROW_MINUTES) * ROW_HEIGHT_PX;
                      const height = (durationMinutes / ROW_MINUTES) * ROW_HEIGHT_PX;
                      const cardStyle = getEvaluationCalendarCardStyle(a);
                      const editable = isEditableAppointment(a);
                      const { lane, lanes } = dayLayout.get(a.id) ?? { lane: 0, lanes: 1 };
                      return (
                        <div
                          key={a.id}
                          data-appointment
                          draggable={editable}
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (editable) setEditingAppointment(a);
                          }}
                          onDragStart={(e) => {
                            const payload: DragPayload = { kind: "reschedule", appointmentId: a.id, durationMinutes };
                            dragPayloadRef.current = payload;
                            e.dataTransfer.setData("application/json", JSON.stringify(payload));
                          }}
                          className={`grid-cell-focusable absolute ${editable ? "cursor-pointer" : "cursor-default"} overflow-hidden rounded-[14px] p-2 text-xs shadow-xs hover:ring-2 active:cursor-grabbing transition-all hover:scale-[1.01] ${
                            cardStyle.isPending
                              ? "border-2 border-status-pending bg-status-pending-soft ring-2 ring-status-pending/50 hover:ring-status-pending shadow-md"
                              : "border hover:ring-chart/50"
                          } ${flashIds.has(a.id) ? "animate-pulse ring-4 ring-status-pending" : ""}`}
                          style={{
                            top,
                            height,
                            left: `calc(${(lane / lanes) * 100}% + 4px)`,
                            width: `calc(${100 / lanes}% - 8px)`,
                            background: cardStyle.background,
                            borderColor: cardStyle.borderColor,
                          }}
                          title={`${cardStyle.kindLabel} · ${a.patientName} · ${timeLabel(a.startsAt, CLINIC_TIMEZONE)} · ${a.therapistName} · ${a.roomName}${
                            cardStyle.isPending ? " (⏳ Aguardando aprovação do supervisor — clique para confirmar e enviar WhatsApp)" : ""
                          }${editable ? " — clique para editar/confirmar/desmarcar" : ""}`}
                        >
                          <div className="flex items-center justify-between gap-1 leading-snug">
                            <p className="flex min-w-0 items-center gap-1.5 font-bold text-ink text-[12px]">
                              <span
                                aria-label={`Avaliador: ${a.therapistName}`}
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ background: therapistColor(a.therapistId) }}
                              />
                              <span className="truncate">{a.patientName}</span>
                            </p>
                            {cardStyle.isPending ? (
                              <span className="shrink-0 rounded bg-status-pending-text px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow-xs animate-pulse">
                                {cardStyle.badgeText}
                              </span>
                            ) : cardStyle.badgeText ? (
                              <span
                                className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold"
                                style={{ background: "var(--color-accent-2-200)", color: "var(--color-accent-2-800)" }}
                              >
                                {cardStyle.badgeText}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-ink-soft text-[11px] mt-0.5 font-medium">
                            {timeLabel(a.startsAt, CLINIC_TIMEZONE)}
                            {showRoomName ? ` · ${a.roomName}` : ""}
                          </p>
                          {cardStyle.isPending && (
                            <div className="mt-1 flex items-center justify-between gap-1 rounded bg-status-pending-soft/90 px-1.5 py-0.5 text-[10px] font-bold text-status-pending-text border border-status-pending">
                              <span className="flex items-center gap-1 truncate">
                                👉 Clique p/ confirmar
                              </span>
                              <span className="shrink-0 text-[9px] text-status-pending-text">💬 WhatsApp</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {preview && (
                      <div
                        aria-hidden
                        className="pointer-events-none absolute left-0.5 right-0.5 z-10 overflow-hidden rounded-md border-2 border-dashed p-1 text-[10px] font-semibold leading-tight"
                        style={{
                          top: ((parseTimeToMinutes(preview.time) - DAY_START_HOUR * 60) / ROW_MINUTES) * ROW_HEIGHT_PX,
                          height: (preview.durationMinutes / ROW_MINUTES) * ROW_HEIGHT_PX,
                          background: preview.error ? "var(--status-falta-bg)" : "var(--color-accent-100)",
                          borderColor: preview.error ? "var(--color-status-negative-text)" : "var(--color-accent)",
                          color: preview.error ? "var(--color-status-negative-text)" : "var(--color-ink, inherit)",
                        }}
                      >
                        <p>
                          {preview.time}–{minutesToTime(parseTimeToMinutes(preview.time) + preview.durationMinutes)}
                        </p>
                        <p className="truncate font-normal">
                          {preview.error ?? (preview.kind === "pool" ? "Avaliador automático" : "Reagendar")}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {slotDialog && (
        <ScheduleDialog
          dialog={slotDialog}
          readyPool={schedulablePool}
          weekDays={week.days}
          rooms={rooms}
          roomId={roomId}
          therapists={therapists}
          therapistId={therapistId}
          error={dialogError}
          pending={scheduling}
          onChange={setSlotDialog}
          onRoomChange={setRoomId}
          onTherapistChange={setTherapistId}
          onConfirm={confirmSchedule}
          onSuggest={() => void applyNearestSuggestion(false)}
          onClose={() => setSlotDialog(null)}
        />
      )}

      {editingAppointment && (
        <EditAppointmentDialog
          appointment={editingAppointment}
          rooms={rooms}
          pending={pendingEdit}
          onSave={async (date, time, editRoomId) => {
            setPendingEdit(true);
            const res = await updateEvaluationAppointmentAction({
              appointmentId: editingAppointment.id,
              date,
              time,
              roomId: editRoomId,
              durationMinutes: appointmentDuration(editingAppointment),
              keepStatus: editingAppointment.origin === "sessao",
            });
            setPendingEdit(false);
            if (!res.success) {
              toast(res.error, "error");
              return;
            }
            toast("Agendamento atualizado com sucesso.", "success");
            setEditingAppointment(null);
            await Promise.all([fetchWeek(), fetchPool()]);
          }}
          onCancelAppointment={async () => {
            setPendingEdit(true);
            const res = await cancelEvaluationAppointmentAction(editingAppointment.id);
            setPendingEdit(false);
            if (!res.success) {
              toast(res.error, "error");
              return;
            }
            toast(`${editingAppointment.patientName} desmarcado(a) e retornado(a) para a fila.`, "success");
            setEditingAppointment(null);
            await Promise.all([fetchWeek(), fetchPool()]);
          }}
          onConfirmProvisional={async () => {
            setPendingEdit(true);
            const res = await confirmEvaluationAppointmentAction(editingAppointment.id);
            setPendingEdit(false);
            if (!res.success) {
              toast(res.error, "error");
              return;
            }
            if (res.warning) {
              toast(`Agendamento de ${editingAppointment.patientName} confirmado, mas atenção: ${res.warning}`, "info");
            } else {
              toast(`Agendamento de ${editingAppointment.patientName} confirmado! Notificação enviada por WhatsApp ao responsável.`, "success");
            }
            setEditingAppointment(null);
            await Promise.all([fetchWeek(), fetchPool()]);
          }}
          onRejectOffer={async () => {
            setPendingEdit(true);
            const res = await rejectEvaluationOfferAction(editingAppointment.id);
            setPendingEdit(false);
            if (!res.success) {
              toast(res.error, "error");
              return;
            }
            toast(`Horário recusado. ${editingAppointment.patientName}: novas opções enviadas ao responsável.`, "success");
            setEditingAppointment(null);
            await Promise.all([fetchWeek(), fetchPool()]);
          }}
          onClose={() => setEditingAppointment(null)}
        />
      )}
    </div>
  );
}
