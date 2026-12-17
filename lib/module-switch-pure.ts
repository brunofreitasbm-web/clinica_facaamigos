import { ROLE_HOME, isPathAllowedForRole, type Role } from "./roles.ts";

/**
 * Troca rápida entre módulos (botão ao lado da logo do cabeçalho).
 *
 * Só existe para quem tem acesso a mais de um módulo de trabalho: o supervisor
 * (Coordenação e Recepção) e o gestor (todos, no lugar da antiga faixa escura global). A regra de acesso é a mesma do
 * guard (isPathAllowedForRole) — se a rota deixar de ser liberada para o
 * papel, a opção some sozinha.
 */
const MODULES = [
  { label: "Gestão", href: ROLE_HOME.gestor, base: "/gestor" },
  { label: "Coordenação", href: ROLE_HOME.supervisor, base: "/supervisao" },
  { label: "Recepção", href: ROLE_HOME.recepcao, base: "/recepcao" },
  { label: "Faturamento", href: ROLE_HOME.faturamento, base: "/faturamento" },
  { label: "Financeiro", href: "/financeiro", base: "/financeiro" },
  { label: "Terapeuta", href: ROLE_HOME.terapeuta, base: "/terapeuta" },
] as const;

export type ModuleSwitchTarget = { label: string; href: string };

function isUnder(pathname: string, base: string) {
  return pathname === base || pathname.startsWith(base + "/");
}

/**
 * Para onde dá para ir a partir daqui: os outros módulos que o papel acessa.
 * Lista vazia = não mostrar o botão (papel com um módulo só, ou rota fora dos módulos).
 * Supervisor só alterna Coordenação ↔ Recepção; gestor vê todos.
 */
export function moduleSwitchTargets(role: string | null | undefined, pathname: string | null): ModuleSwitchTarget[] {
  if ((role !== "supervisor" && role !== "gestor") || !pathname) return [];
  const current = MODULES.find((m) => isUnder(pathname, m.base));
  if (!current) return [];
  return MODULES.filter((m) => m !== current)
    .filter((m) => role === "gestor" || m.base === "/supervisao" || m.base === "/recepcao")
    .filter((m) => isPathAllowedForRole(role as Role, m.href))
    .map(({ label, href }) => ({ label, href }));
}
