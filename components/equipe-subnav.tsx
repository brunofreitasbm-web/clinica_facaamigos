import { SubNav } from "@/components/sub-nav";

interface EquipeSubnavProps {
  activeTab: "bonificacao" | "bonificacao-config" | "metas" | "faixas";
}

const ITEMS = [
  { key: "bonificacao", label: "PLR & Desempenho", href: "/gestor/bonificacao" },
  { key: "bonificacao-config", label: "Configurar & Simular", href: "/gestor/bonificacao/config" },
  { key: "metas", label: "Metas por Cargo", href: "/gestor/metas" },
  { key: "faixas", label: "Contratos & Valor por módulo", href: "/gestor/configuracoes/profissionais" },
] as const;

export function EquipeSubnav({ activeTab }: EquipeSubnavProps) {
  return <SubNav label="Subseções de Equipe & Desempenho" items={ITEMS} activeTab={activeTab} />;
}
