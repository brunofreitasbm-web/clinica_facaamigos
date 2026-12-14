"use client";

import { usePathname } from "next/navigation";
import { ExternalLink, type LucideIcon } from "lucide-react";
import { Menu, MenuLink } from "@/components/ui/menu";

export type NavGroupLink = {
  key: string;
  label: string;
  href: string;
  icon?: LucideIcon;
  /** Prefixos extras que também marcam o item como ativo (ex.: feriados dentro de disponibilidade). */
  match?: readonly string[];
  /** Leva para fora do módulo: ganha o ícone de saída. */
  external?: boolean;
};

/**
 * Dropdown categorizado pra barra do <ModuleHeader> — usado quando um módulo
 * tem itens de apoio demais pra caber lado a lado (achado real: a barra da
 * Coordenação tinha 11 abas/links espremidos, ver supervisao-header.tsx).
 * Fica no `actions` do ModuleHeader em vez de virar um `ModuleNavItem`, já
 * que esse tipo só representa link único ou aba — não agrupamento.
 */
export function NavGroupDropdown({ label, icon: Icon, links }: { label: string; icon?: LucideIcon; links: readonly NavGroupLink[] }) {
  const pathname = usePathname();
  const isLinkActive = (l: NavGroupLink) => [l.href, ...(l.match ?? [])].some((h) => pathname === h || pathname?.startsWith(h + "/"));
  const hasActive = links.some(isLinkActive);

  return (
    <Menu
      label={label}
      tone="on-accent"
      active={hasActive}
      trigger={
        <>
          {Icon && <Icon size={15} aria-hidden />}
          {label}
        </>
      }
    >
      {links.map((l) => {
        const LinkIcon = l.icon;
        return (
          <MenuLink key={l.key} href={l.href} current={isLinkActive(l)}>
            {LinkIcon && <LinkIcon size={14} aria-hidden />}
            {l.label}
            {l.external && <ExternalLink size={11} aria-label="(sai do módulo)" />}
          </MenuLink>
        );
      })}
    </Menu>
  );
}
