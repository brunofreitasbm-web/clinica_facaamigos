"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, CalendarDays, ClipboardList, Target, Users, type LucideIcon } from "lucide-react";
import { hideTerapeutaNav, terapeutaActiveKey, terapeutaNavItems, type TerapeutaNavKey } from "@/lib/terapeuta-nav";

/**
 * Nav do portal do terapeuta — antes duplicada literalmente em
 * app/terapeuta/page.tsx e app/terapeuta/pacientes/page.tsx (cada uma
 * com o item ativo hardcoded diferente). Extraída pra app/terapeuta/agenda
 * e app/terapeuta/prontuario (e a ficha do paciente,
 * app/terapeuta/paciente/[patientId]/page.tsx) usarem a mesma nav sem
 * duplicar de novo.
 *
 * "Pendências" saiu (07/09→08/09/2026): era uma âncora de página
 * (`/terapeuta#pendencias`), não uma rota, e nenhum call site passava
 * `active="pendencias"` — a contagem já aparece no card de alerta da Hoje.
 * No lugar entraram Agenda e Prontuário, que são rotas de verdade.
 *
 * Abaixo de `md` (tablet), a barra inferior fixa é a navegação. A partir
 * de `md` ela some (`md:hidden`) e uma barra superior persistente assume
 * (`hidden md:flex`) — sem ela, a navegação principal desaparecia por
 * completo em qualquer tablet (08/09/2026).
 *
 * Vive em app/terapeuta/layout.tsx (10/09/2026). Antes era renderizada por
 * dentro de cada page.tsx, o que desmontava e remontava a barra a cada
 * navegação — e, como ficava depois do conteúdo, a barra superior `sticky`
 * só aparecia no fim da página. Os links eram `<a href>`, então todo clique
 * era um reload completo: era essa a "quebra" percebida ao trocar de tela.
 * O item ativo agora sai do pathname, não de uma prop por página.
 */
const ICONS: Record<TerapeutaNavKey, LucideIcon> = {
  hoje: CalendarCheck,
  agenda: CalendarDays,
  pacientes: Users,
  prontuario: ClipboardList,
  pts: Target,
};

export function TerapeutaBottomNav({ role, canCreatePts = false }: { role?: string | null; canCreatePts?: boolean }) {
  const pathname = usePathname();
  const active = terapeutaActiveKey(pathname);
  const navItems = terapeutaNavItems(canCreatePts);

  // Só pro papel terapeuta de verdade — gestor/supervisor abrindo a evolução
  // pra assinar por um colega não usam a nav do portal do terapeuta.
  if (hideTerapeutaNav(pathname, role)) return null;

  return (
    <>
      <nav
        className="sticky top-0 z-10 hidden justify-center gap-2 border-b border-divider bg-surface px-4 py-2 md:flex"
        aria-label="Navegação do terapeuta"
      >
        {navItems.map(({ key, href, label }) => {
          const Icon = ICONS[key];
          return (
            <Link key={key} href={href} aria-current={active === key ? "page" : undefined} className="tab-pill">
              <Icon size={18} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <nav
        className={`fixed inset-x-0 bottom-0 z-10 grid ${canCreatePts ? "grid-cols-5" : "grid-cols-4"} border-t border-divider bg-surface/95 py-1.5 shadow-lg backdrop-blur-sm md:hidden`}
        aria-label="Navegação do terapeuta"
      >
        {navItems.map(({ key, href, label }) => {
          const Icon = ICONS[key];
          return (
            <Link key={key} href={href} aria-current={active === key ? "page" : undefined} className="tab-bottom">
              <span className="tab-bottom-icon" aria-hidden="true">
                <Icon size={24} aria-hidden />
              </span>
              <span className="mt-0.5 text-nav-compact leading-tight tracking-tight">{label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
