"use client";

import { ModuleHeader } from "@/components/module-header";

const NAV_ITEMS = [
  { key: "competencia", label: "Mês de faturamento", href: "/faturamento" },
  { key: "portal", label: "Cobrança no portal", href: "/faturamento/portal" },
  { key: "glosas", label: "Glosas", href: "/faturamento/glosas" },
  { key: "repasses", label: "Repasses", href: "/faturamento/repasses" },
  { key: "metricas", label: "Minha bonificação", href: "/faturamento/metricas" },
] as const;

export function FaturamentoHeader() {
  return <ModuleHeader module="Faturamento" homeHref="/faturamento" navLabel="Seções do faturamento" items={NAV_ITEMS} />;
}
