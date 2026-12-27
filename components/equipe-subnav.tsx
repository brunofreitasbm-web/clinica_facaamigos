import { SubNav } from "@/components/sub-nav";

interface EquipeSubnavProps {
  activeTab: "bonificacao" | "bonificacao-config" | "metas" | "incentivo" | "destaques" | "faixas";
}

const ITEMS = [
  { key: "bonificacao", label: "PLR e desempenho", href: "/gestor/bonificacao" },
  { key: "bonificacao-config", label: "Configurar e simular", href: "/gestor/bonificacao/config" },
  { key: "metas", label: "Metas por Cargo", href: "/gestor/metas" },
  { key: "incentivo", label: "Incentivo", href: "/gestor/incentivo" },
  { key: "destaques", label: "Destaques", href: "/gestor/destaques" },
  { key: "faixas", label: "Contratos e valores", href: "/gestor/configuracoes/profissionais" },
] as const;

export function EquipeSubnav({ activeTab }: EquipeSubnavProps) {
  return <SubNav label="Subseções de Equipe" items={ITEMS} activeTab={activeTab} />;
}
