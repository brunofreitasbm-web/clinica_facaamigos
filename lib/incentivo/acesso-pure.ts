/** Quem o gestor pode escolher para receber o incentivo. */
export const PAPEIS_DO_INCENTIVO = ["supervisor", "terapeuta"] as const;

export const podeReceberIncentivo = (papel: string | null | undefined): boolean =>
  (PAPEIS_DO_INCENTIVO as readonly string[]).includes(papel ?? "");
