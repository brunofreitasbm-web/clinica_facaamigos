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
 * Diferenciação visual na Agenda de Anamnese e Devolutiva usando tokens do DESIGN.md:
 * - Anamnese / 1ª Avaliação: papel com borda neutra (var(--color-paper) / var(--color-neutral-600))
 * - Sessão de Devolutiva: destaque secundário (var(--color-accent-2-100) / var(--color-accent-2-700))
 * - Aguardando confirmação (WhatsApp): destaque pendente (var(--color-status-pending-soft) / var(--color-status-pending))
 */
export function getEvaluationCalendarCardStyle(a: {
  origin: string;
  isProvisional?: boolean;
  status?: string;
  confirmedAt?: string | null;
  checkinAt?: string | null;
}): CalendarCardStyle {
  const isDevolutiva = a.origin === "patient_feedback";
  const isPending = a.origin !== "sessao" && aguardaConfirmacao(a);

  if (a.origin === "sessao") {
    return {
      isDevolutiva: false,
      isPending: false,
      background: "var(--color-bg)",
      borderColor: "var(--color-paper-line-strong)",
      badgeText: null,
      kindLabel: "Sessão",
    };
  }

  if (isPending) {
    return {
      isDevolutiva,
      isPending: true,
      background: "var(--color-status-pending-soft)",
      borderColor: "var(--color-status-pending)",
      badgeText: isDevolutiva ? "⚡ DEVOLUTIVA" : "⚡ PENDENTE",
      kindLabel: isDevolutiva ? "Devolutiva" : "Anamnese",
    };
  }

  if (isDevolutiva) {
    return {
      isDevolutiva: true,
      isPending: false,
      background: "var(--color-accent-2-100)",
      borderColor: "var(--color-accent-2-700)",
      badgeText: "Devolutiva",
      kindLabel: "Devolutiva",
    };
  }

  return {
    isDevolutiva: false,
    isPending: false,
    background: "var(--color-paper)",
    borderColor: "var(--color-neutral-600)",
    badgeText: null,
    kindLabel: "Anamnese",
  };
}
