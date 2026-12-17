import { ROLE_HOME, isPathAllowedForRole, type Role } from "./roles.ts";

/**
 * Troca rápida entre módulos (botão ao lado da logo do cabeçalho).
 *
 * Só existe para quem tem acesso a mais de um módulo de trabalho: hoje, o
 * supervisor, que abre a Coordenação (/supervisao) e a Recepção (/recepcao).
 * A regra de acesso é a mesma do guard (isPathAllowedForRole) — se a rota
 * deixar de ser liberada para o papel, o botão some sozinho.
 */
const SWITCHABLE = [
  { label: "Coordenação", href: ROLE_HOME.supervisor },
  { label: "Recepção", href: ROLE_HOME.recepcao },
] as const;

export type ModuleSwitchTarget = { label: string; href: string };

function isUnder(pathname: string, base: string) {
  return pathname === base || pathname.startsWith(base + "/");
}

/**
 * Para onde o botão leva: o outro módulo do par, ou null quando não deve
 * aparecer (sem papel, papel com um módulo só, ou fora de um dos dois módulos).
 */
export function moduleSwitchTarget(role: string | null | undefined, pathname: string | null): ModuleSwitchTarget | null {
  if (role !== "supervisor" || !pathname) return null;
  const current = SWITCHABLE.find((m) => isUnder(pathname, m.href));
  if (!current) return null;
  const other = SWITCHABLE.find((m) => m !== current)!;
  if (!isPathAllowedForRole(role as Role, other.href)) return null;
  return other;
}
