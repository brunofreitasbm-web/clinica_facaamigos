import { SubNav } from "@/components/sub-nav";

/**
 * Abas do menu Prontuário. "Avaliação playground" só aparece para quem pode
 * ver (supervisão, gestão e terapeuta avaliador). `base` é a rota raiz do
 * prontuário de cada papel.
 */
export function ProntuarioSubnav({
  base,
  activeTab,
  showPlayground,
}: {
  base: "/terapeuta/prontuario" | "/supervisao/prontuario-unificado";
  activeTab: "pacientes" | "playground";
  showPlayground: boolean;
}) {
  if (!showPlayground) return null;
  return (
    <SubNav
      label="Seções do Prontuário"
      activeTab={activeTab}
      items={[
        { key: "pacientes", label: "Pacientes", href: base },
        { key: "playground", label: "Ambiente Naturalístico", href: `${base}/playground` },
      ]}
    />
  );
}
