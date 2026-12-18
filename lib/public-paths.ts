// Prefixos de rota abertos (sem sessão). Compartilhado pelo middleware e por lib/recadastro.ts.
// Prefixos abertos: a tela pública do check-in por QR (app/checkin), sua
// API (app/api/checkin), a ficha que a família preenche por link
// (app/ficha). Precisam ser prefixo, não igualdade
// exata, porque o token vai no path (/checkin/<token>, /ficha/<token>).
// "/login" continua tratado à parte por igualdade — é o único caminho que
// também expulsa quem já está logado (ver o uso de LOGIN_PATH abaixo); um
// recepcionista logado precisa conseguir abrir /checkin para testar o
// cartaz sem ser redirecionado e /ficha para conferir o link antes de mandar
// para a família.
//
// /robots.txt (app/robots.ts) também entra: é pedido por crawler, sem cookie
// de sessão — sem isso aqui, o middleware o redirecionava para /login.
//
// /api/webhooks e /api/twilio também precisam ser públicos: são chamados
// pelo Twilio (webhook inbound, voice/twiml, voice/status) ou pelo Vercel
// Cron (rotas */trigger), nenhum dos dois manda cookie de sessão do
// Supabase. Sem isso o middleware redirecionava pra /login e o Twilio
// recebia HTML em vez de TwiML (erro 12200 "document parse failure") —
// mensagens de WhatsApp chegavam no Twilio mas nunca apareciam na Central
// de Atendimento. Essas rotas já se autenticam por conta própria (assinatura
// X-Twilio-Signature ou header CRON_SECRET), então ficam abertas com
// segurança aqui.
export const PUBLIC_PREFIXES = [
  "/checkin",
  "/api/checkin",
  "/ficha",
  // Aceite de pagamento automático: a família abre o link do e-mail/WhatsApp sem login (token de 256 bits).
  "/pagamento",
  "/robots.txt",
  "/api/webhooks",
  // MCP da clínica (consulta pelo Gemini): sem cookie de sessão; autentica por segredo no link
  // (/api/mcp/<token>, env MCP_ACCESS_TOKEN) e devolve 404 sem o token certo.
  "/api/mcp",
  "/api/twilio",
  // Cron do Asaas (x-cron-secret): emite boletos e concilia pagamentos.
  "/api/asaas",
  // Workers de fundo chamados pelo pg_cron (jobs process_registration_drafts
  // e process_insurance_intake). Sem isso o middleware responde a página de
  // login com 200, e o cron "tem sucesso" enquanto nada é processado — foi o
  // que manteve os rascunhos do WhatsApp parados em `pending`. Como as rotas
  // do Twilio acima, elas se autenticam por conta própria (x-cron-secret) e
  // devolvem 401 sem o header, então abrir aqui é seguro.
  "/api/extractions",
  "/api/intake",
  // Agente local do robô do portal do plano (docs/portal-robot.md): chama sem
  // cookie de sessão e se autentica pelo próprio token (Authorization: Bearer),
  // devolvendo 401 sem ele — mesmo raciocínio das rotas acima.
  "/api/portal-robot",
  // Ponte do PDV com a avaliação do playground (docs/playground-bridge-contract.md):
  // chamada servidor a servidor pela Edge Function do PDV, sem cookie de sessão.
  // Toda rota se autentica por conta própria (HMAC-SHA256 do corpo + horário,
  // janela de 5 min) e devolve 401 sem assinatura válida, então abrir aqui é
  // seguro. Sem isso o middleware redirecionava para /login e a ponte nunca
  // funcionava.
  "/api/playground",
  // Plataforma de jogos (interativa): busca e registro de atividade complementar,
  // chamados servidor a servidor, sem cookie de sessão. Cada rota se autentica por
  // HMAC-SHA256 (x-fa-timestamp em ms + x-fa-signature, janela de 5 min) e devolve 401
  // sem assinatura válida, então abrir aqui é seguro.
  "/api/jogos",
  // Reconciliador do Google Calendar, chamado pelo pg_cron/pg_net sem cookie de
  // sessão (migration 20260913250000). A rota exige o header x-cron-secret e
  // devolve 401 sem ele. Sem este prefixo o middleware respondia a tela de login
  // com 200 e o cron "tinha sucesso" sem reconciliar nada.
  "/api/google-calendar",
  // Publicações programadas do mural da família, chamadas pelo pg_cron/pg_net sem
  // cookie de sessão (migration 20261218150000). A rota exige x-cron-secret e
  // devolve 401 sem ele; sem este prefixo o middleware responderia a tela de
  // login com 200 e o cron "teria sucesso" sem publicar nada.
  "/api/mural-familia",
  // Porta de entrada do Hub de Gestão (app/auth/sso): chega sem sessão por
  // definição — é ela que cria a sessão a partir do token de uso único.
  "/auth/sso",
  "/esqueci-senha",
  "/primeiro-acesso",
];

// Rotas que só exigem sessão válida, sem o guard de papel (lib/supabase/middleware.ts):
// nenhum prefixo de ROLE_ALLOWED_PREFIXES cobre todos os papéis que as chamam.
// A decisão de acesso de verdade é do próprio route handler.
//  - /api/arquivos: links de "abrir arquivo" em telas de vários papéis (RLS via client de sessão).
//  - /api/ux-events: telemetria de UX de qualquer papel.
//  - /api/aba: evolução por voz do terapeuta (a rota confere a sessão e responde 401 sem ela);
//    "/api" não está nos prefixos do terapeuta, então o guard redirecionava o fetch para /terapeuta.
//  - /api/bonus-widget: placar de recepção e supervisão (a rota confere sessão e papel).
export const SESSION_ONLY_PREFIXES = ["/api/arquivos", "/api/ux-events", "/api/aba", "/api/bonus-widget"];

export function isSessionOnlyPath(pathname: string): boolean {
  return SESSION_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
