"use client";

import { usePathname } from "next/navigation";
import { SubNav, type SubNavItem } from "@/components/sub-nav";
import { EquipeSubnav } from "@/components/equipe-subnav";

/**
 * Abas das seções da Gestão que não têm página própria de abas: Visão geral
 * (BI + NPS), Pacientes (lista + guias) e Incentivo (aba de Equipe). As outras
 * seções (Equipe, Qualidade) renderizam a própria sub-barra dentro das páginas.
 * Vive no layout, então o item ativo sai do pathname (sem piscar a cada clique).
 */
const SECTIONS: { label: string; exact?: boolean; items: readonly SubNavItem[] }[] = [
  {
    label: "Seções da visão geral",
    items: [
      { key: "inteligencia", label: "Indicadores (BI)", href: "/gestor/inteligencia" },
      { key: "plano", label: "Plano 2027", href: "/gestor/plano" },
      { key: "nps", label: "Satisfação (NPS)", href: "/gestor/nps" },
      { key: "enquetes", label: "Enquetes das famílias", href: "/gestor/enquetes" },
    ],
  },
  {
    label: "Seções de pacientes",
    exact: true,
    items: [
      { key: "pacientes", label: "Todos os pacientes", href: "/gestor/pacientes" },
      { key: "autorizacoes", label: "Guias e autorizações", href: "/gestor/autorizacoes" },
      { key: "mural", label: "Mural da família", href: "/gestor/mural" },
    ],
  },
];

const isUnder = (p: string, base: string) => p === base || p.startsWith(base + "/");

export function GestorSectionTabs() {
  const pathname = usePathname() ?? "";

  if (isUnder(pathname, "/gestor/incentivo")) return <EquipeSubnav activeTab="incentivo" />;

  for (const section of SECTIONS) {
    const active = section.items.find((i) => (section.exact ? pathname === i.href : isUnder(pathname, i.href)));
    if (active) return <SubNav label={section.label} items={section.items} activeTab={active.key} />;
  }
  return null;
}
