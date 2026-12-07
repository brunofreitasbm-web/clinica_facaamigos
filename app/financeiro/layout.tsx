import { ModuleHeader } from "@/components/module-header";

const NAV_ITEMS = [
  { key: "repasses", label: "Repasses & Glosas", href: "/financeiro" },
  { key: "contratos", label: "Contratos Particulares", href: "/financeiro/contratos" },
  { key: "contas-a-pagar", label: "Contas a Pagar", href: "/financeiro/contas-a-pagar" },
  { key: "dre", label: "DRE & Fluxo de Caixa", href: "/financeiro/dre" },
] as const;

/** Módulo próprio, só do gestor: nenhum outro papel tem "/financeiro" em lib/roles.ts. */
export default function FinanceiroLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ModuleHeader module="Financeiro" homeHref="/financeiro" navLabel="Seções do financeiro" items={NAV_ITEMS} />
      {children}
    </div>
  );
}
