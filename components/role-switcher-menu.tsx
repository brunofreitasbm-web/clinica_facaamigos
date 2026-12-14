"use client";

import { LayoutGrid } from "lucide-react";
import { Menu, MenuLink } from "@/components/ui/menu";

type ModuleLink = { label: string; href: string };

export function RoleSwitcherMenu({ links }: { links: readonly ModuleLink[] }) {
  return (
    <Menu
      label="Módulos disponíveis"
      triggerLabel="Alternar módulos do sistema"
      tone="on-dark"
      align="left"
      trigger={
        <>
          <LayoutGrid size={15} aria-hidden />
          <span>Módulos</span>
        </>
      }
    >
      {links.map((mod) => (
        <MenuLink key={mod.href} href={mod.href}>
          {mod.label}
        </MenuLink>
      ))}
    </Menu>
  );
}
