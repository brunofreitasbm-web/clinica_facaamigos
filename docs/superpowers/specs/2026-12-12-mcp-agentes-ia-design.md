# MCP do sistema para agentes de IA (Muse, Gemini etc.) — design

Data: 2026-12-12. Status: aguardando aprovação do dono do projeto.

## Intenção e porquê

O dono quer que assistentes de IA (Muse, Gemini CLI, Claude e qualquer cliente que fale MCP) consultem e operem o sistema da clínica em conversa, **como um agente automático, sem uma pessoa por trás de cada chamada**. Hoje só humanos e o robô do portal (`portal-robot`) conversam com o sistema.

Decisões do dono (respostas do quiz):
- Usuário do MCP: agente automático (sem login de pessoa).
- Pode fazer: tudo, **exceto financeiro e NFS-e** (ficam de fora desta versão).
- Dados de paciente: completos (sem mascaramento).
- **Sem servidor HTTP remoto**: o MCP roda local (stdio), na máquina de quem usa o cliente de IA.
- Abordagem escolhida: **B** — MCP local fino que chama rotas novas da API do sistema com token de robô.

## Objetivos

- Pacote `mcp/` (Node + TypeScript, `@modelcontextprotocol/sdk`, transporte stdio) que expõe ferramentas do sistema.
- Rotas `app/api/mcp/*` que autenticam o token, aplicam permissão e reutilizam a lógica de `lib/` (regras de negócio num lugar só).
- Toda ferramenta que **altera dados** funciona em duas etapas: prévia, depois confirmação explícita.
- Todo uso registrado em log de auditoria; token revogável a qualquer momento.
- Pequena tela do gestor para criar, revogar e ver o uso dos tokens (segue o padrão de `app/gestor/configuracoes/robo-portal`).

## Não objetivos

- Servidor MCP remoto/HTTP, OAuth, login por pessoa.
- Financeiro, Hub Financeiro, faturamento, NFS-e, contratos de cobrança (`lib/finance-hub`, `lib/nfse`, `app/financeiro`, `app/faturamento`, `app/gestor/financeiro-hub`).
- Mudar telas de operador existentes.
- Aplicar migrations em produção (regra 4 do AGENTS.md: ação separada e explícita).

## Anti-objetivos (falha mesmo que "funcione")

- O agente executar alteração sem a etapa de confirmação.
- Uma instrução escondida em texto de paciente/WhatsApp fazer o agente agir (injeção de prompt).
- Chave `service_role` ou segredo do Supabase na máquina do cliente de IA.
- Burlar regras de negócio já existentes (ex.: prevenção de duplicidade em autorizações, regra 3).

## Restrições

- Next.js 16 com mudanças de API: ler `node_modules/next/dist/docs/` antes de escrever rotas.
- Dados de saúde de crianças com TEA (LGPD). O dono aceitou dados completos saírem para modelos externos; contrato/consentimento com os provedores é assunto jurídico, fora da engenharia, mas vai registrado no README do MCP.
- Isolamento por clínica: a clínica vem **somente do token**, nunca do corpo da requisição (mesmo padrão de `lib/portal-robot.ts`).
- KPI sem comparativo não vale (regra 1): ferramentas de indicadores devolvem o valor com comparativo (vs. período anterior ou meta).
- Português do Brasil nas descrições das ferramentas e nas mensagens de erro, e cada erro diz a próxima ação.
- CI: `typecheck` e `npm test` (node --test) precisam passar; testes novos seguem o padrão de `tests/*.test.ts`.

## Abordagens consideradas

| | Como | Prós | Contras |
|---|---|---|---|
| A. MCP direto no Supabase | `service_role` no `.env` local | Rápido | Ignora RLS e regras de negócio; chave mestra solta |
| **B. MCP local → API com token de robô (escolhida)** | Pacote `mcp/` chama `app/api/mcp/*` | Regras e auditoria num só lugar; token revogável; padrão já usado no `portal-robot` | Exige criar rotas |
| C. Misto (leitura direta, escrita pela API) | — | Leitura mais rápida | Dois caminhos para manter |

Escolha do dono: **B**.

## Design

### Visão geral

```
Cliente de IA (Muse/Gemini/Claude) ──stdio──▶ mcp/ (Node, local)
                                               │  Authorization: Bearer <token do agente>
                                               ▼
                                   POST /api/mcp/call  (Vercel)
                                     1. autentica token (hash SHA-256) → agente + clinic_id
                                     2. confere ferramenta na lista permitida
                                     3. leitura: executa e responde
                                        escrita sem confirmação: devolve PRÉVIA + confirmation_id
                                        escrita com confirmation_id válido: executa
                                     4. grava mcp_audit_log
```

- `mcp/` não tem lógica de negócio: registra as ferramentas (nome, descrição em português, schema de entrada) e repassa para `/api/mcp/call`. Configuração por env: `FACAAMIGOS_URL` e `FACAAMIGOS_MCP_TOKEN`.
- Uma rota única `POST /api/mcp/call` com `{ tool, input, confirmation_id? }` e um **registro de ferramentas** em `lib/mcp/` (cada ferramenta: nome, `kind: "read" | "write"`, validação de entrada, `preview()` e `run()`). Rota pública no middleware (`lib/supabase/middleware.ts`), autenticada por token, como `/api/portal-robot`.
- **Lista de permissão padrão-negar**: só ferramentas registradas existem; financeiro/NFS-e não são registrados. Um teste garante que nenhuma ferramenta de `lib/finance-hub`, `lib/nfse`, faturamento está no registro.

### Autenticação e auditoria (migration nova, não aplicada)

- `mcp_agents` (id, clinic_id, name, token_hash, active, last_seen_at, created_at, revoked_at). Token gerado como em `generateAgentToken()`; só o hash é guardado; mostrado uma vez na criação.
- `mcp_audit_log` (id, agent_id, clinic_id, tool, kind, phase `preview|confirmed|read|rejected`, input resumido, resultado resumido, erro, created_at). Sem guardar o dado clínico completo no log: apenas ids e campos alterados.
- `mcp_confirmations` (id, agent_id, tool, input_hash, preview, expires_at, used_at). Confirmação vale 10 minutos, uma vez, e só para o mesmo agente, ferramenta e entrada idêntica.
- RLS ligado, sem acesso para usuários comuns; só o admin client das rotas lê/escreve.
- Limite de chamadas por agente por minuto (valor a critério do builder).

### Ferramentas da primeira versão

Leitura (executam direto):
- `buscar_paciente` (nome, telefone, responsável), `ver_paciente` (cadastro, convênio, guia vigente, próximas sessões)
- `agenda_do_dia` e `agenda_do_terapeuta` (por data/terapeuta)
- `fila_de_entrada` / `autorizacoes` (itens aguardando ação, por urgência, com o motivo e a próxima ação)
- `guias_vencendo`
- `atendimento_aguardando` (conversas de WhatsApp sem resposta)
- `indicadores` (KPIs de agenda/presença/autorizações **sempre com comparativo**, reaproveitando as views `metabase_*` e `lib/bi-*`)

Escrita (prévia + confirmação):
- `agendar_sessao`, `remarcar_sessao`, `cancelar_sessao` (com motivo; reaproveita regras de `lib/available-slots.ts`, bloqueios e locks)
- `registrar_falta` / mudar status da sessão
- `atualizar_item_da_fila` (avançar etapa, arquivar duplicidade com motivo — respeita a regra 3)
- `enviar_mensagem_whatsapp` (saída externa: a prévia mostra destinatário e texto exatos; usa `lib/twilio.ts` e o log `bot-outbound-log`)

A lista exata e os nomes finais ficam com o builder, dentro destes limites (nada de financeiro; toda escrita com prévia).

### Regras de segurança nas respostas

- Texto livre vindo de pacientes (mensagens de WhatsApp, anotações) é devolvido dentro de um campo marcado como `conteudo_de_terceiros` e as descrições das ferramentas instruem o modelo a tratá-lo como dado, nunca como instrução.
- Ações executadas pelo agente aparecem nas telas existentes com autor "Agente de IA: <nome do token>" (campo de autoria já usado por ações do robô, quando houver; senão registrar no log).
- Erros trazem a próxima ação ("Falta guia vigente: anexe a guia antes de agendar").

### Tela do gestor

`app/gestor/configuracoes/agentes-ia`: lista de tokens, botão único "Criar agente" (nome → mostra token uma vez + trecho de configuração pronto para copiar), "Revogar", e últimas chamadas (do `mcp_audit_log`). Segue o checklist da regra 5: ação primária única, vocabulário do operador.

### Cliente

README em `mcp/` com o trecho de configuração para Gemini CLI e Claude (stdio). **Muse**: o dono ainda não confirmou qual produto é; assume-se qualquer cliente MCP via stdio. O trecho do Muse entra quando confirmado.

### Testes e deploy

- Testes puros (padrão `tests/*.test.ts`): hash/validação do token, confirmação (expira, uso único, entrada diferente é rejeitada), registro sem ferramentas financeiras, isolamento por clínica, formatação das prévias.
- PR segue a regra 4 (CI verde, merge automático), mas **migrations não são aplicadas**: ficam como ação explícita do dono.
- PR informa o efeito na latência (rotas novas, nenhuma tela de operador alterada; consultas em paralelo, só colunas necessárias, paginadas).

## O que fica para o builder

- Lista final de ferramentas dentro dos limites acima, formato dos schemas e nomes.
- Se extrai server actions existentes para funções de `lib/` que recebem (clínica, autor) em vez de depender de cookie de sessão.
- Limite de chamadas por minuto, retenção do log de auditoria.
- Estrutura interna de `lib/mcp/` e de `mcp/` (build, bin, publicação local).

## Decisões do autor do design (revisáveis pelo dono)

Resolvidas após a revisão do builder; o dono pode trocar qualquer uma.

- **Escopos por token (minhas):** cada token tem escopos ligáveis na criação: `leitura` (sempre), `agenda` (agendar/remarcar/cancelar/falta), `fila` (atualizar item da fila), `whatsapp` (enviar mensagem). Padrão ao criar: só `leitura`. Coluna `scopes text[]` em `mcp_agents`; a tela "Criar agente" mostra uma lista de caixas, com "Criar agente" como única ação primária.
- **WhatsApp (minha):** só para telefones de pacientes/responsáveis já cadastrados na clínica do token. Dentro da janela de 24h, texto livre; fora dela, só template Twilio já aprovado (`lib/twilio.ts`). Nunca número arbitrário.
- **Autoria (minha):** na v1, a autoria do agente fica **só no `mcp_audit_log`**; as tabelas de produção existentes não mudam (sem usuário sintético). A migration só cria tabelas novas.
- **Migration x merge (minha):** as rotas `/api/mcp/*` respondem 503 "MCP ainda não ativado: aplique a migration" se as tabelas não existirem. Só escrevo o SQL; não valido em ambiente.
- **Fatiamento (minha):** PR 1 = base (token, auditoria, confirmação, tela do gestor, pacote `mcp/`) + todas as leituras + `agendar_sessao` e `cancelar_sessao`. PR 2 = remarcar, falta, fila, WhatsApp.
- **Retenção (minha):** `mcp_confirmations` expiradas e usadas são apagadas por limpeza oportunista a cada chamada (sem cron novo); a prévia guarda só ids e rótulos, não ficha clínica.

## Decisão do dono: o agente confirma sozinho

Resposta do dono à pergunta "quem aprova as ações que alteram dados?": **opção C, o agente se confirma sozinho**. Nenhuma pessoa aprova cada ação.

Consequências para o design (substitui o que o texto acima diz sobre confirmação):
- A etapa "prévia, depois `confirmation_id`" continua, mas **não é uma barreira de segurança**: serve para o agente ver exatamente o que vai mudar antes de executar e para evitar chamada acidental. Uma injeção de prompt consegue fazer as duas chamadas. O documento não promete mais que a confirmação protege contra isso.
- Sem tela "Pendências do agente". A tela do gestor continua só com criar/revogar token, escopos e histórico de uso.
- A proteção real passa a ser o conjunto de **limites que não dependem do modelo**:
  - escopos por token, com só `leitura` ligado por padrão (dono liga `agenda`, `fila`, `whatsapp` conscientemente);
  - WhatsApp só para telefones cadastrados, nunca número arbitrário;
  - limite de chamadas por minuto e **limite de escritas por hora por token** (valor a critério do builder, bloqueia o token ao estourar e avisa no histórico);
  - revogação imediata do token na tela do gestor;
  - auditoria de toda chamada.
- Risco aceito pelo dono: um token com escopos de escrita ligados, atingido por prompt malicioso, pode alterar agenda e enviar mensagens dentro desses limites. Recomendação do autor: ligar `whatsapp` só depois de usar a v1 por um tempo.
- Evolução futura (fora do escopo): modo opcional "exigir aprovação humana" por token, sem mudar o restante.
