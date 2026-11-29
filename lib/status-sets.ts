// Conjuntos de status reutilizados em várias telas. "Sessão que não ocorreu"
// fica em lib/appointment-visibility.ts (fonte única própria).

/** Sessão marcada e ainda não realizada (a confirmar ou confirmada). */
export const BOOKED_APPOINTMENT_STATUSES = ["agendada", "confirmada"] as const;

export function isBookedAppointmentStatus(status: string): boolean {
  return (BOOKED_APPOINTMENT_STATUSES as readonly string[]).includes(status);
}

/** Sessão que entra no denominador de falta e ocupação (aconteceu ou a família faltou). */
export function isOccupancyStatus(status: string): boolean {
  return status === "realizada" || status === "falta_familia";
}

/** Oferta de 1ª avaliação ainda em andamento, inclusive aguardando a supervisão. */
export const OPEN_OFFER_STATUSES = ["aguardando_interesse", "aguardando_escolha", "aguardando_supervisor"] as const;

/** Oferta que ainda depende da família (antes da escolha do horário). */
export const OFFER_AWAITING_FAMILY_STATUSES = ["aguardando_interesse", "aguardando_escolha"] as const;

/** Rascunho de cadastro (registration_drafts) ainda aberto: base da regra de duplicidade por telefone. */
export const OPEN_DRAFT_STATUSES: readonly string[] = ["pending", "processing", "extracted", "failed"];
