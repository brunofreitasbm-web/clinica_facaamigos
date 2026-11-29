import { SubNav } from "@/components/sub-nav";

interface FinanceiroSubnavProps {
  activeTab: "repasses" | "contratos" | "contas-a-pagar" | "dre";
}

const ITEMS = [
  { key: "repasses", label: "Repasses & Glosas", href: "/gestor/financeiro" },
  { key: "contratos", label: "Contratos Particulares", href: "/gestor/contratos" },
  { key: "contas-a-pagar", label: "Contas a Pagar", href: "/gestor/financeiro/contas-a-pagar" },
  { key: "dre", label: "DRE & Fluxo de Caixa", href: "/gestor/financeiro/dre" },
] as const;

export function FinanceiroSubnav({ activeTab }: FinanceiroSubnavProps) {
  return <SubNav label="Subseções do Financeiro" items={ITEMS} activeTab={activeTab} />;
}
