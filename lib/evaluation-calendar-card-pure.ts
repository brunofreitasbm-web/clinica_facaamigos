import { aguardaConfirmacao } from "./evaluation-pending-pure.ts";

export type CalendarCardStyle = {
  isDevolutiva: boolean;
  isPending: boolean;
  background: string;
  borderColor: string;
  badgeText: string | null;
  kindLabel: string;
};

/**
 * Diferenciação visual na Agenda de Anamnese e Devolutiva:
 * - Anamnese / 1ª Avaliação: creme com borda verde-musgo (#fdf6e9 / #4a6358)
 * - Sessão de Devolutiva: lavanda suave com borda índigo (#ede9fe / #6d28d9)
 * - Aguardando confirmação (WhatsApp): destaque âmbar (#fff9eb / #f59e0b)
 */
export function getEvaluationCalendarCardStyle(a: {
  origin: string;
  isProvisional?: boolean;
  status?: string;
  confirmedAt?: string | null;
  checkinAt?: string | null;
}): CalendarCardStyle {
  const isDevolutiva = a.origin === "patient_feedback";
  const isPending = aguardaConfirmacao(a);

  if (isPending) {
    return {
      isDevolutiva,
      isPending: true,
      background: "#fff9eb",
      borderColor: "#f59e0b",
      badgeText: isDevolutiva ? "⚡ DEVOLUTIVA" : "⚡ PENDENTE",
      kindLabel: isDevolutiva ? "Devolutiva" : "Anamnese",
    };
  }

  if (isDevolutiva) {
    return {
      isDevolutiva: true,
      isPending: false,
      background: "#ede9fe",
      borderColor: "#6d28d9",
      badgeText: "Devolutiva",
      kindLabel: "Devolutiva",
    };
  }

  return {
    isDevolutiva: false,
    isPending: false,
    background: "#fdf6e9",
    borderColor: "#4a6358",
    badgeText: null,
    kindLabel: "Anamnese",
  };
}
