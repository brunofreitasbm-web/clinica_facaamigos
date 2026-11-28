// lib/weekday-labels.ts — nomes curtos dos dias da semana, sem dependências.
// Listas "SUN_FIRST": índice 0 = domingo (convenção de getUTCDay). As demais começam na segunda.

export const WEEKDAY_SHORT_SUN_FIRST = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
export const WEEKDAY_SHORT_LOWER_SUN_FIRST = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;
export const WEEKDAY_SHORT_MON_FRI = ["Seg", "Ter", "Qua", "Qui", "Sex"] as const;
export const WEEKDAY_SHORT_MON_SAT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
