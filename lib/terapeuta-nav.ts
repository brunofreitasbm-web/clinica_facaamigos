// Itens e regra do item ativo da navegação do portal do terapeuta (sem React, testável).

export type TerapeutaNavKey = "hoje" | "agenda" | "pacientes" | "prontuario" | "pts";

export const TERAPEUTA_NAV_ITEMS: ReadonlyArray<{ key: TerapeutaNavKey; href: string; label: string }> = [
  { key: "hoje", href: "/terapeuta", label: "Hoje" },
  { key: "agenda", href: "/terapeuta/agenda", label: "Agenda" },
  { key: "pacientes", href: "/terapeuta/pacientes", label: "Pacientes" },
  { key: "prontuario", href: "/terapeuta/prontuario", label: "Prontuário" },
];

export const TERAPEUTA_PTS_ITEM = { key: "pts" as TerapeutaNavKey, href: "/terapeuta/pts/novo", label: "Novo PTS" };

/** Quem pode criar PTS ganha o quinto item. */
export function terapeutaNavItems(canCreatePts: boolean) {
  return canCreatePts ? [...TERAPEUTA_NAV_ITEMS, TERAPEUTA_PTS_ITEM] : [...TERAPEUTA_NAV_ITEMS];
}

/**
 * A ficha do paciente e o prontuário compartilham o item "Prontuário"; a
 * evolução de sessão pertence à "Hoje". Ordem importa: `/terapeuta/paciente`
 * e `/terapeuta/pacientes` são prefixos distintos e vêm antes do fallback.
 */
export function terapeutaActiveKey(pathname: string | null): TerapeutaNavKey | null {
  if (!pathname) return null;
  if (pathname === "/terapeuta" || pathname.startsWith("/terapeuta/evolucao")) return "hoje";
  if (pathname.startsWith("/terapeuta/pts")) return "pts";
  if (pathname.startsWith("/terapeuta/agenda")) return "agenda";
  if (pathname.startsWith("/terapeuta/pacientes")) return "pacientes";
  if (pathname.startsWith("/terapeuta/prontuario") || pathname.startsWith("/terapeuta/paciente/")) return "prontuario";
  return null;
}

/** Evolução aberta por gestor/supervisor (assinar pelo colega) não usa a nav do terapeuta. */
export function hideTerapeutaNav(pathname: string | null, role?: string | null): boolean {
  return !!pathname?.startsWith("/terapeuta/evolucao") && role !== "terapeuta";
}
