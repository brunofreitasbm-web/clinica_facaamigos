import { SubNav } from "@/components/sub-nav";

interface FinanceiroSubnavProps {
  activeTab: "repasses";
}

const ITEMS = [
  { key: "repasses", label: "Repasses & Glosas", href: "/gestor/financeiro" },
] as const;

export function FinanceiroSubnav({ activeTab }: FinanceiroSubnavProps) {
  return <SubNav label="Subseções do Financeiro" items={ITEMS} activeTab={activeTab} />;
}
