import { SectionSidebar } from "@/components/section-sidebar";

// Tudo aqui é entidade da clínica (quem, o quê, onde) — o oposto de
// Configurações (parâmetros de sistema, ver
// app/gestor/configuracoes/config-sidebar.tsx).
const SIDEBAR_ITEMS = [
  { group: "Pessoas", key: "colaboradores", label: "Colaboradores e contas", href: "/gestor/cadastros/colaboradores" },
  { group: "Pessoas", key: "familias", label: "Famílias", href: "/gestor/cadastros/familias" },
  { group: "Pessoas", key: "especialidades", label: "Especialidades", href: "/gestor/cadastros/especialidades" },
  { group: "Atendimento", key: "convenios", label: "Planos de saúde", href: "/gestor/cadastros/convenios" },
  { group: "Atendimento", key: "tipos-atendimento", label: "Tipos de atendimento", href: "/gestor/cadastros/tipos-atendimento" },
  { group: "Atendimento", key: "protocolos", label: "Protocolos", href: "/gestor/cadastros/protocolos" },
  { group: "Atendimento", key: "comportamentos", label: "Comportamentos-alvo", href: "/gestor/cadastros/comportamentos" },
  { group: "Atendimento", key: "modalidades-at", label: "Modalidades de AT", href: "/gestor/cadastros/modalidades-at" },
  { group: "Atendimento", key: "intervencoes", label: "Intervenções", href: "/gestor/cadastros/intervencoes" },
  { group: "Atendimento", key: "pts-templates", label: "Modelos do PTS", href: "/gestor/cadastros/pts-templates" },
  { group: "Espaço e regras", key: "locais-avaliacao", label: "Locais de avaliação", href: "/gestor/cadastros/locais-avaliacao" },
  { group: "Espaço e regras", key: "salas", label: "Salas e recursos", href: "/gestor/cadastros/salas" },
  { group: "Espaço e regras", key: "estoque", label: "Estoque e almoxarifado", href: "/gestor/cadastros/estoque" },
  // Antes "Trava": o que um operador precisa esperar de outro (permissões de fluxo). A Auditoria (LGPD) saiu
  // daqui e mora em Qualidade.
  { group: "Espaço e regras", key: "trava", label: "Permissões de fluxo", href: "/gestor/cadastros/trava" },
] as const;

export function CadastrosSidebar() {
  return <SectionSidebar title="Clínica" items={SIDEBAR_ITEMS} />;
}
