import { SubNav } from "@/components/sub-nav";

interface AuditoriaSubnavProps {
  activeTab: "lgpd" | "sessoes" | "ouvidoria" | "uso";
}

const ITEMS = [
  { key: "lgpd", label: "Quem acessou prontuários", href: "/gestor/auditoria" },
  { key: "sessoes", label: "Sessões canceladas", href: "/gestor/auditoria/sessoes" },
  { key: "ouvidoria", label: "Ouvidoria e incidentes", href: "/gestor/ouvidoria" },
  { key: "uso", label: "Facilidade de uso", href: "/gestor/facilidade-de-uso" },
] as const;

export function AuditoriaSubnav({ activeTab }: AuditoriaSubnavProps) {
  return <SubNav label="Subseções de Qualidade" items={ITEMS} activeTab={activeTab} />;
}
