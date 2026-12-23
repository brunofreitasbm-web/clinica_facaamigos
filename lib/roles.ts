export const ROLES = [
  "gestor",
  "supervisor",
  "terapeuta",
  "recepcao",
  "faturamento",
  "responsavel",
] as const;

export type Role = (typeof ROLES)[number];

/** Papéis de equipe: famílias têm tela própria (Cadastros > Famílias), não entram em Colaboradores. */
export const STAFF_ROLES = ROLES.filter((r) => r !== "responsavel");

export const ROLE_LABEL: Record<Role, string> = {
  gestor: "Gestor",
  supervisor: "Supervisão",
  terapeuta: "Terapeuta",
  recepcao: "Recepção",
  faturamento: "Faturamento",
  responsavel: "Família",
};

export const ROLE_HOME: Record<Role, string> = {
  gestor: "/gestor/inteligencia",
  supervisor: "/supervisao",
  terapeuta: "/terapeuta",
  recepcao: "/recepcao",
  faturamento: "/faturamento",
  responsavel: "/familia",
};

/**
 * Prefixos de rota que cada papel pode abrir, além da própria home
 * (`ROLE_HOME`). O guard em `lib/supabase/middleware.ts` libera qualquer
 * caminho que comece por um destes prefixos; fora daqui, redireciona pra
 * home. `gestor` não usa esta lista — é isento do guard (acessa tudo).
 *
 * As exceções abaixo existem porque algumas telas seguem em módulo
 * diferente do papel que as opera no dia a dia (ex.: supervisão precisa
 * abrir a ficha do paciente da recepção e os relatórios do terapeuta a
 * partir do painel de Fluxos; faturamento precisa ver o código de
 * prestador cadastrado em Convênios pra gerar guia TISS, e abrir a ficha
 * do paciente a partir dos links "ver paciente" do próprio módulo de
 * faturamento/guias).
 */
export const ROLE_ALLOWED_PREFIXES: Record<Role, string[]> = {
  gestor: [],
  // A aba Fluxos da Supervisão é uma
  // trilha de atalhos deliberada por cima de quase todo o dia a dia da
  // Recepção (agenda, ficha do paciente, fila de WhatsApp, documentos,
  // pendências) e dos relatórios do Terapeuta — por isso o acesso é ao
  // módulo inteiro, não a subcaminhos avulsos.
  supervisor: [
    "/supervisao",
    "/recepcao",
    "/terapeuta/paciente",
    "/terapeuta/avaliacao-naturalistica",
    "/gestor/cadastros/salas",
    "/gestor/cadastros/comportamentos",
    // Acompanha o Acompanhamento Terapêutico (AT) do mesmo jeito que já
    // acompanha o restante do atendimento clínico.
    "/at",
    // Versão mobile (PWA) da Central de Atendimento — mesma tela que já
    // acompanha em /recepcao, só que pensada pra caber no celular.
    "/m/atendimento",
  ],
  // Todo terapeuta pode abrir /at — quem não tem `is_at_professional` é
  // redirecionado pelo próprio app/at/layout.tsx, não pelo middleware (a
  // flag é por perfil, não por papel).
  terapeuta: ["/terapeuta", "/at"],
  // /m/atendimento é a versão mobile (PWA) da Central de Atendimento de
  // /recepcao/atendimento — mesmo papel, mesma tela, só que fora da home
  // "/recepcao" (o middleware só libera por prefixo).
  recepcao: ["/recepcao", "/m/atendimento"],
  faturamento: ["/faturamento", "/gestor/cadastros/convenios", "/recepcao/pacientes"],
  responsavel: ["/familia"],
};

/**
 * Regra do guard de papel em `lib/supabase/middleware.ts`: libera a home do papel e os prefixos de
 * `ROLE_ALLOWED_PREFIXES`; `gestor` (ou papel desconhecido/ausente) não passa pelo guard. Pura, para testar
 * que uma rota nova (ex.: o GET do detalhe da Fila) não é redirecionada para a home.
 */
export function isPathAllowedForRole(role: Role | undefined, pathname: string): boolean {
  if (!role || role === "gestor") return true;
  const home = ROLE_HOME[role];
  if (!home) return true;
  return [home, ...ROLE_ALLOWED_PREFIXES[role]].some((prefix) => pathname.startsWith(prefix));
}
