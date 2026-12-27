"use client";

import { ModuleHeader, type ModuleNavItem } from "@/components/module-header";

/**
 * Cabeçalho do módulo Gestão — o <ModuleHeader> compartilhado (ver
 * components/module-header.tsx), como Recepção, Faturamento e Coordenação.
 *
 * Vive em app/gestor/layout.tsx (10/09/2026). Antes era renderizada por
 * dentro de 20 page.tsx/loading.tsx, cada uma passando `active` na mão: a
 * barra desmontava e remontava a cada navegação, e nos loadings vinha com
 * `active={null}` — o sublinhado sumia no meio da transição e reaparecia em
 * outro item. Era essa a "quebra" percebida ao trocar de módulo.
 *
 * O item ativo agora sai do pathname (dentro do ModuleHeader). Como várias
 * telas moram fora do prefixo do próprio grupo (bonificação e metas são
 * abas de Equipe, ouvidoria é aba de
 * Auditoria), o `match` de cada item é a fonte de verdade.
 */
const NAV_ITEMS = [
  // Reagrupado por tarefa (9 → 7 itens). Cada item reúne telas que o gestor usa juntas; as abas ficam
  // dentro da seção (GestorSectionTabs no layout, ou a sub-barra da própria página).
  { key: "visao", label: "Visão geral", href: "/gestor/inteligencia", match: ["/gestor/inteligencia", "/gestor/plano", "/gestor/nps"] },
  { key: "equipe", label: "Equipe", href: "/gestor/bonificacao", match: ["/gestor/bonificacao", "/gestor/metas", "/gestor/incentivo", "/gestor/destaques"] },
  { key: "pacientes", label: "Pacientes", href: "/gestor/pacientes", match: ["/gestor/pacientes", "/gestor/autorizacoes", "/gestor/mural"] },
  { key: "qualidade", label: "Qualidade", href: "/gestor/auditoria", match: ["/gestor/auditoria", "/gestor/ouvidoria", "/gestor/facilidade-de-uso"] },
  { key: "cadastros", label: "Cadastros", href: "/gestor/cadastros" },
  { key: "relatorios", label: "Relatórios", href: "/gestor/relatorios" },
  { key: "configuracoes", label: "Configurações", href: "/gestor/configuracoes" },
] as const;

export function GestorNav({ npsBadge }: { npsBadge?: React.ReactNode }) {
  const items: ModuleNavItem[] = NAV_ITEMS.map((item) => ({
    ...item,
    badgeSlot: item.key === "visao" ? npsBadge : undefined,
  }));

  return (
    <ModuleHeader
      module="Gestão"
      homeHref="/gestor/inteligencia"
      navLabel="Seções da gestão"
      items={items}
      // Menu Painel removido: a marca leva à Inteligência BI, que agora
      // reúne as métricas operacionais.
      // Maturidade não é item desta barra — nenhum item fica sublinhado.
      noActiveOn={["/gestor/maturidade"]}
    />
  );
}
