# Programação de publicações no Mural da Família: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publicar toda semana, sozinho, um recado no mural de cada família que já fez login e avisar cada responsável por e-mail.

**Architecture:** O gestor mantém uma biblioteca de publicações com data (`family_broadcasts`). O `pg_cron` chama, em dia útil às 10h, a rota `/api/mural-familia/publicar`. A rota executa a função SQL `publish_due_family_broadcasts()` (cria os `feed_posts` e as entregas, de forma idempotente) e depois envia o e-mail de aviso de cada entrega pendente pelo Brevo. Nada muda na RLS do mural existente.

**Tech Stack:** Next.js (App Router, Server Components, Server Actions), Supabase (Postgres, RLS, `pg_cron`/`pg_net`), Brevo via `lib/email.ts`, `node:test` com `--experimental-strip-types`, pgTAP em `supabase/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-18-programacao-mural-familia-design.md` (seção 8 revisa as demais; em caso de conflito vale a seção 8).

## Global Constraints

- Antes de escrever código Next.js, ler o guia relevante em `node_modules/next/dist/docs/` (AGENTS.md: esta versão tem mudanças incompatíveis).
- Resposta e textos de tela em português do Brasil, simples, sem jargão nem nome de tabela na tela.
- Regras de marca nos textos públicos: sem "aniversário"; produto gratuito é "mapeamento", nunca "avaliação" ou "teste"; sem telefone, e-mail ou preço; sem promessa de resultado; sem travessão.
- Toda Server Action começa com `requireStaff` (`lib/require-staff.ts`) e entra na lista de `tests/actions-require-staff-static.test.ts`.
- Rota chamada pelo `pg_cron`: `cronRoute` (`lib/cron-route.ts`, header `x-cron-secret`) e prefixo liberado em `lib/public-paths.ts` com comentário.
- Migrations seguem o padrão `YYYYMMDDHHMMSS_nome.sql` (a última existente é `20261218120000_assinatura_recorrente.sql`). Migration **não** é aplicada em produção sem pedido explícito do dono.
- Tela do gestor: Server Component com `loading.tsx`, uma ação primária ("Nova publicação"), botão com estado de envio e sem duplo clique, erro que diz a próxima ação.
- E-mail: só enviar para `guardians.email` preenchido; o e-mail nunca reproduz o texto da publicação.
- Verificação final de cada tarefa: `npm run typecheck` e `npm test` verdes.

## Review Focus

1. Responsável com dois filhos: recebe um post e um e-mail, não dois (teste na Tarefa 1 e na Tarefa 3).
2. Job rodando duas vezes no mesmo dia: não duplica post nem e-mail (Tarefas 1 e 3).
3. Brevo fora do ar ou sem chave: o post já está publicado e o e-mail fica pendente para a próxima rodada, sem repetir os já enviados (Tarefa 3).
4. Responsável sem e-mail, sem termo aceito ou de paciente inativo: não recebe nada e não derruba a rodada (Tarefas 1 e 3).
5. Outra clínica: nunca recebe publicação nem e-mail de campanha alheia (Tarefa 1).

---

### Task 1: Banco: tabelas, RLS, autor da clínica e função de publicação

**Files:**
- Create: `supabase/migrations/20261218140000_family_broadcasts.sql`
- Test: `supabase/tests/20261218140000_family_broadcasts_test.sql`

**Interfaces:**
- Produces (SQL):
  - `family_broadcasts(id, clinic_id, title, body, scheduled_for timestamptz, status text check in ('agendada','publicada','pausada'), created_by, published_at, created_at)`.
  - `family_broadcast_deliveries(broadcast_id, profile_id, patient_id, feed_post_id, notified_at timestamptz null, notify_attempts int default 0, notify_error text null, created_at)` com chave primária `(broadcast_id, profile_id)`.
  - `clinics.family_broadcast_author_id uuid references profiles(id)`.
  - `publish_due_family_broadcasts() returns integer` (`security definer`, `set search_path = public`), devolve quantas entregas criou. Revogada de `public`; executável só por `service_role`.
- Consumes: tabelas `guardians` (colunas `profile_id`, `portal_enabled`, `lgpd_consent_at`, `patient_id`), `patients` (`clinic_id`, `status`), `feed_posts`.

- [ ] **Step 1: Escrever o teste pgTAP** em `supabase/tests/20261218140000_family_broadcasts_test.sql`, no estilo de `022_family_feed_test.sql` (`begin; select plan(N); ... rollback;`, usuários em `auth.users`, perfis, pacientes). Cenário: clínica A com responsável R1 (dois filhos, `lgpd_consent_at` preenchido, `portal_enabled` true), R2 (um filho, sem termo aceito), R3 (aceitou, paciente `inativo`), R4 (aceitou, dois responsáveis na mesma criança com R5); clínica B com R6 elegível. Campanha da clínica A `agendada` com `scheduled_for` no passado e outra no futuro. Asserções:
  - `publish_due_family_broadcasts()` retorna 3 (R1, R4 e R5);
  - R1 tem 1 entrega e 1 `feed_post` (na criança de vínculo mais antigo);
  - R4 e R5 apontam para o **mesmo** `feed_post_id`;
  - R2, R3 e R6 não têm entrega; R6 não recebe a campanha da clínica A;
  - a campanha passada vira `publicada` com `published_at`; a futura continua `agendada`;
  - segunda chamada retorna 0 e não cria `feed_posts` novos;
  - o `body` do post tem `{{responsavel}}` trocado por `família`;
  - `feed_posts.author_id` é `clinics.family_broadcast_author_id`;
  - como `authenticated` com papel `recepcao`, `select` em `family_broadcasts` devolve 0 linhas; com papel `gestor` da clínica A devolve as da clínica A.
- [ ] **Step 2: Rodar o teste e ver falhar.** Comando: `supabase test db` (se o ambiente não tiver Supabase local, aplicar a migration e o teste em um banco descartável via `psql`). Esperado: falha porque as tabelas não existem.
- [ ] **Step 3: Escrever a migration** com as tabelas acima, `alter table clinics add column family_broadcast_author_id`, índice `(status, scheduled_for)`, RLS ligada nas duas tabelas e políticas `select`/`insert`/`update` apenas para `app_current_role() = 'gestor'` com `clinic_id = current_clinic_id()` (entregas: só `select`). A função: em uma única transação por campanha vencida (`status='agendada' and scheduled_for <= now()`, `for update skip locked`), escolhe por `profile_id` elegível (responsável com `portal_enabled`, `profile_id` não nulo, `lgpd_consent_at` não nulo, paciente `ativo` da mesma `clinic_id`) a criança de vínculo mais antigo, insere um `feed_posts` por criança distinta (substituindo `{{responsavel}}` por `família`), insere as entregas com `on conflict (broadcast_id, profile_id) do nothing`, e marca a campanha `publicada`. Tudo em instruções de conjunto, sem laço por família. Se `clinics.family_broadcast_author_id` for nulo, pular a clínica sem erro (a campanha continua `agendada`).
- [ ] **Step 4: Rodar o teste e ver passar.** Mesmo comando do passo 2. Esperado: todas as asserções passam.
- [ ] **Step 5: Commit.** `git add supabase/migrations/20261218140000_family_broadcasts.sql supabase/tests/20261218140000_family_broadcasts_test.sql && git commit -m "feat(mural): tabelas e função de publicação em massa"`

### Task 2: Textos e regras puras (e-mail, substituição, calendário sugerido)

**Files:**
- Create: `lib/mural-broadcast-pure.ts`, `lib/mural-calendar.ts`
- Test: `tests/mural-broadcast-pure.test.ts`, `tests/mural-calendar.test.ts`

**Interfaces:**
- Produces (`lib/mural-broadcast-pure.ts`):
  - `renderFeedBody(body: string): string`: troca `{{responsavel}}` por `família`.
  - `firstName(fullName: string | null | undefined): string`: primeiro nome com inicial maiúscula, ou `"família"` se vazio.
  - `buildBroadcastEmail(input: { guardianName: string | null; portalUrl: string }): { subject: string; html: string; text: string }`. Assunto exatamente `Tem novidade no mural da família`. O corpo cita o primeiro nome, tem um botão/link para `portalUrl` com o rótulo `Abrir o mural`, e **não** contém o texto de nenhuma publicação.
  - `nextTuesdayAt10(from: Date): Date` (terça seguinte às 10h de Brasília, sempre depois de `from`).
- Produces (`lib/mural-calendar.ts`): `SUGGESTED_BROADCASTS: readonly { week: number; title: string; body: string }[]` com as 12 publicações da seção 5 do spec, textos copiados dela (a 10ª é a do cupom do Wi-Fi), e `scheduleSuggestedBroadcasts(start: Date): { title: string; body: string; scheduled_for: string }[]` com uma por semana a partir de `start`.

- [ ] **Step 1: Escrever os testes.**
  - `renderFeedBody("Oi, {{responsavel}}!")` é `"Oi, família!"`; texto sem variável não muda.
  - `firstName("maria da silva")` é `"Maria"`; `firstName("  ")` e `firstName(null)` são `"família"`.
  - `buildBroadcastEmail({guardianName:"Ana Souza", portalUrl:"https://x/familia"})` tem `subject === "Tem novidade no mural da família"`, `html` contém `Ana` e `href="https://x/familia"`, e não contém `{{`.
  - `nextTuesdayAt10(new Date("2026-12-18T12:00:00-03:00"))` é `2026-12-22T10:00:00-03:00`; chamado numa terça às 09h devolve o mesmo dia às 10h; chamado numa terça às 10h01 devolve a terça seguinte.
  - Calendário: `SUGGESTED_BROADCASTS.length === 12`, semanas 1 a 12 sem repetição; nenhum `body` casa `/anivers/i`, `/\bteste\b/i`, `/\d{4,}/` (telefone ou valor) nem contém travessão (`—` ou `–`); o corpo 12 contém `mapeamento` e nenhum outro corpo contém `avaliação`; `scheduleSuggestedBroadcasts` gera 12 datas com 7 dias de intervalo, todas às 10h de Brasília.
- [ ] **Step 2: Rodar e ver falhar.** `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/mural-broadcast-pure.test.ts tests/mural-calendar.test.ts`. Esperado: falha por módulo inexistente.
- [ ] **Step 3: Implementar os dois módulos** com as assinaturas acima. O HTML do e-mail segue o estilo simples dos outros e-mails do app (ver `lib/appointment-swap-notify.ts` e `CLINIC_BRAND` em `lib/clinic-identity.ts`), com cores da paleta do projeto e contraste AA.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Esperado: PASS.
- [ ] **Step 5: Commit.** `git add lib/mural-broadcast-pure.ts lib/mural-calendar.ts tests/mural-broadcast-pure.test.ts tests/mural-calendar.test.ts && git commit -m "feat(mural): textos, e-mail e calendário sugerido"`

### Task 3: Rota do cron, envio dos e-mails e agendamento

**Files:**
- Create: `lib/mural-broadcast-notify.ts`, `app/api/mural-familia/publicar/route.ts`, `supabase/migrations/20261218150000_family_broadcasts_cron.sql`
- Modify: `lib/public-paths.ts` (adicionar o prefixo `"/api/mural-familia"` com comentário no estilo dos vizinhos)
- Test: `tests/mural-broadcast-notify.test.ts`

**Interfaces:**
- Consumes: `publish_due_family_broadcasts()` (Tarefa 1), `buildBroadcastEmail` e `firstName` (Tarefa 2), `sendEmail` de `lib/email.ts`.
- Produces: `notifyPendingDeliveries(deps: { fetchPending: (limit: number) => Promise<PendingDelivery[]>; send: (m: { to: string; subject: string; html: string; text: string }) => Promise<{ success: boolean; error?: string }>; mark: (profileId: string, broadcastId: string, r: { ok: true } | { ok: false; error: string }) => Promise<void>; portalUrl: string; limit?: number }): Promise<{ sent: number; failed: number }>`, com `PendingDelivery = { broadcastId: string; profileId: string; guardianName: string | null; email: string | null }`. Injeção de dependências evita mocks de módulo.

- [ ] **Step 1: Escrever o teste** de `notifyPendingDeliveries` com dependências falsas: envia 1 e-mail por entrega com e-mail; entrega sem e-mail é ignorada (conta como nem enviada nem falha); falha do `send` chama `mark` com `{ok:false}` e a rodada continua; quando `send` lança exceção, conta como falha; respeita `limit`; `sent`/`failed` batem.
- [ ] **Step 2: Rodar e ver falhar.** `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/mural-broadcast-notify.test.ts`. Esperado: falha por módulo inexistente.
- [ ] **Step 3: Implementar `notifyPendingDeliveries`** (envios em lotes pequenos, sem laço de consulta por linha).
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Esperado: PASS.
- [ ] **Step 5: Implementar a rota** `POST /api/mural-familia/publicar` com `cronRoute`: chama a RPC pelo `createAdminClient()`; monta `fetchPending` (entregas com `notified_at is null` e `notify_attempts < 5`, juntando `guardians.email` e `full_name` por `profile_id`, uma linha por `profile_id`); `mark` grava `notified_at` no sucesso, ou incrementa `notify_attempts` e grava `notify_error` na falha; `portalUrl` vem de `NEXT_PUBLIC_APP_URL` + `/familia`. Responde `{ published, sent, failed }`. Sem `BREVO_API_KEY`, não marcar nada e responder 200 com `sent: 0` e aviso no log.
- [ ] **Step 6: Migration do cron** `20261218150000_family_broadcasts_cron.sql`, copiando a forma de `20260913250000_google_calendar_sync_reconcile_cron.sql`: `cron.schedule('publish_family_broadcasts', '0 13 * * 1-5', ...)` (13h UTC = 10h de Brasília) com `net.http_post` para `/api/mural-familia/publicar`, bloco `exception` fail-soft.
- [ ] **Step 7: Verificar.** `npm run typecheck && npm test`. Esperado: sem erros.
- [ ] **Step 8: Commit.** `git add lib/mural-broadcast-notify.ts app/api/mural-familia lib/public-paths.ts supabase/migrations/20261218150000_family_broadcasts_cron.sql tests/mural-broadcast-notify.test.ts && git commit -m "feat(mural): rota do cron e e-mail de aviso"`

### Task 4: Tela do gestor e perfil dedicado de autor

**Files:**
- Create: `app/gestor/mural/page.tsx`, `app/gestor/mural/loading.tsx`, `app/gestor/mural/actions.ts`, `app/gestor/mural/broadcast-form.tsx`, `lib/mural-author.ts`
- Modify: `tests/actions-require-staff-static.test.ts` (incluir `app/gestor/mural/actions.ts` em `FILES`); navegação do gestor para apontar para `/gestor/mural` (seguir o padrão do menu em `app/gestor/layout.tsx`)
- Test: `tests/mural-author.test.ts`

**Interfaces:**
- Consumes: `nextTuesdayAt10`, `scheduleSuggestedBroadcasts` (Tarefa 2); tabelas da Tarefa 1.
- Produces:
  - `ensureBroadcastAuthor(deps: { findAuthorId: () => Promise<string | null>; createAuthUser: () => Promise<string>; createProfile: (id: string) => Promise<void>; saveAuthorId: (id: string) => Promise<void> }): Promise<string>`: devolve o id existente; se não houver, cria o usuário sem login (e-mail fictício no domínio `.invalid`, sem senha utilizável), o perfil `full_name = "Equipe FaçaAmigos"`, `role = 'faturamento'`, `active = false`, e grava `clinics.family_broadcast_author_id`.
  - Server Actions: `createBroadcast(formData)`, `setBroadcastPaused(id: string, paused: boolean)`, `publishBroadcastNow(id: string)` (define `scheduled_for = now()` e chama a RPC `publish_due_family_broadcasts()` e `notifyPendingDeliveries` na hora, pelo client admin), `loadSuggestedCalendar()`. Todas começam com `requireStaff` e conferem papel `gestor`.

- [ ] **Step 1: Escrever o teste de `ensureBroadcastAuthor`** com dependências falsas: com id existente, não cria nada e devolve o id; sem id, chama `createAuthUser`, `createProfile` e `saveAuthorId` uma vez cada, nessa ordem, e devolve o id novo; segunda chamada em sequência (simulando a primeira já salva) não recria.
- [ ] **Step 2: Rodar e ver falhar.** `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/mural-author.test.ts`. Esperado: falha por módulo inexistente.
- [ ] **Step 3: Implementar `lib/mural-author.ts`** e o adaptador do Supabase Admin que o conecta.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Esperado: PASS.
- [ ] **Step 5: Implementar a tela e as ações.** Página (Server Component, consultas em paralelo): lista as próximas publicações por data e as publicadas com "Entregue a N famílias" e quantos e-mails saíram; ação primária "Nova publicação" (formulário com texto, data e hora, pré-preenchida com `nextTuesdayAt10(new Date())`); "Pausar" e "Publicar agora" no próprio item; com a biblioteca vazia, mostrar "Carregar calendário sugerido" (1 clique) como ação primária no lugar. Mensagem de erro com próxima ação, por exemplo: "Nenhuma família elegível ainda. Peça aos responsáveis para aceitar o termo no portal." Botões com estado de envio e sem duplo clique. Atualização otimista no "Pausar".
- [ ] **Step 6: Atualizar `tests/actions-require-staff-static.test.ts`** e rodar `npm run typecheck && npm test`. Esperado: verde.
- [ ] **Step 7: Conferir a tela com o app rodando** (skill `run`): abrir `/gestor/mural`, criar uma publicação, pausar e carregar o calendário sugerido; registrar cliques da tarefa principal e latência observada no corpo do PR.
- [ ] **Step 8: Commit.** `git add app/gestor/mural lib/mural-author.ts tests/mural-author.test.ts tests/actions-require-staff-static.test.ts app/gestor/layout.tsx && git commit -m "feat(mural): tela do gestor e perfil dedicado de autor"`

### Task 5: Fechamento

**Files:**
- Modify: `docs/contexto-mural-da-familia.md` (nova seção "Fluxo D: publicações programadas" e atualizar a limitação 2: agora existe aviso por e-mail nas publicações programadas)

- [ ] **Step 1: Atualizar o documento** de contexto com o fluxo D (tabelas, cron, e-mail).
- [ ] **Step 2: Verificar** `npm run typecheck && npm test && npm run lint`. Esperado: sem erros.
- [ ] **Step 3: Commit, push e PR** com checklist da regra 5 (cliques, ação primária, o que foi escondido) e efeito na latência (medido ou "não medido"). O PR avisa que as duas migrations **não foram aplicadas** em produção e que o `pg_cron` depende de `app.settings.app_url` e `app.settings.cron_secret`.
- [ ] **Step 4: Depois do merge, com pedido explícito do dono:** aplicar as migrations no Supabase, abrir `/gestor/mural`, carregar o calendário e conferir a primeira rodada em `family_broadcast_deliveries`.

## Pendências de decisão do dono (não bloqueiam as tarefas 1 a 4)

- **Sem opção de parar de receber o e-mail.** O aviso sai toda semana por 12 semanas. Sugestão: na Tarefa 3, incluir no rodapé do e-mail "Você recebe este aviso porque tem acesso ao portal da família" e, numa versão seguinte, um controle em "Privacidade". Confirmar se o dono aceita esse risco.
- **Remetente.** `lib/email.ts` envia como "Instituto Faça Amigos". Confirmar se serve para o aviso da clínica.
