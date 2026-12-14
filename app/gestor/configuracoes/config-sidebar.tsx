import { SectionSidebar } from "@/components/section-sidebar";

// Só parâmetros de sistema ficam aqui — quem mexe é o gestor, mas o que se
// configura não é uma entidade da clínica (isso é Cadastros, ver
// app/gestor/cadastros/cadastros-sidebar.tsx): são regras, contas e
// integrações do próprio sistema.
//
// "Usuários & Permissões" aponta direto pra /gestor/cadastros/colaboradores
// (10/09/2026, atualizado quando Colaboradores & Contas saiu do módulo
// Equipe e virou item de Cadastros). Antes apontava pra
// /gestor/configuracoes/usuarios, que é só um redirect server-side pra lá: o
// clique começava uma navegação pra Configurações e terminava em outra
// seção, sem aviso e com um round-trip a mais. A rota antiga continua
// redirecionando (compat de link salvo), mas saiu do caminho do clique — e
// o item ganha a marca de cross-link.
const SIDEBAR_ITEMS = [
  { key: "dados-da-clinica", label: "Dados da Clínica", href: "/gestor/configuracoes/dados-da-clinica" },
  { key: "prioridades", label: "Regras de Agendamento", href: "/gestor/configuracoes/prioridades-avaliacao" },
  { key: "usuarios", label: "Usuários & Permissões", href: "/gestor/cadastros/colaboradores", external: true },
  { key: "cupom-checkin", label: "Cupom de Check-in", href: "/gestor/configuracoes/cupom-checkin" },
  { key: "mensalidade-particular", label: "Mensalidade particular", href: "/gestor/configuracoes/mensalidade-particular" },
  { key: "nota-fiscal", label: "Nota Fiscal", href: "/gestor/configuracoes/nota-fiscal" },
  { key: "robo-portal", label: "Envio de guias (robô)", href: "/gestor/configuracoes/robo-portal" },
] as const;

export function ConfigSidebar() {
  return <SectionSidebar title="Sistema" items={SIDEBAR_ITEMS} />;
}
