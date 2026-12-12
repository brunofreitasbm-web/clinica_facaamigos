import { SubNav } from "@/components/sub-nav";

interface AuditoriaSubnavProps {
  activeTab: "lgpd" | "sessoes" | "ouvidoria" | "uso";
}

const ITEMS = [
  { key: "lgpd", label: "Acesso a Prontuários (LGPD)", href: "/gestor/auditoria" },
  { key: "sessoes", label: "Sessões canceladas", href: "/gestor/auditoria/sessoes" },
  { key: "ouvidoria", label: "Ouvidoria & Incidentes", href: "/gestor/ouvidoria" },
  { key: "uso", label: "Facilidade de uso", href: "/gestor/facilidade-de-uso" },
] as const;

export function AuditoriaSubnav({ activeTab }: AuditoriaSubnavProps) {
  return <SubNav label="Subseções de Auditoria" items={ITEMS} activeTab={activeTab} />;
}
