# Auditoria: velocidade e código sem uso (07/12/2026)

Análise por leitura de código e estatísticas do banco. Nada foi alterado. Os ganhos não foram medidos em navegação logada.

Volume atual: 98 pacientes, 83 agendamentos, 375 documentos. A lentidão vem da distância e das consultas em fila, não da quantidade de dados.

## 1. Velocidade, por ordem de ataque

### Onda 1: pouco esforço, risco baixo

| # | O que | Onde | Correção |
|---|---|---|---|
| 1 | Servidor nos EUA (`iad1`), banco em São Paulo | não há `vercel.json` | `{"regions":["gru1"]}` (conferir preço da região) |
| 2 | Menus pré-carregam páginas inteiras, com consultas | `components/module-header.tsx:199`, `section-sidebar.tsx:61`, `terapeuta-bottom-nav.tsx:92,118` | remover `prefetch={true}` |
| 3 | Recepção espera a fila inteira só para o número do selo | `app/recepcao/layout.tsx:20-37` | selo em `<Suspense>`, como em `app/gestor/layout.tsx` |
| 4 | Telas sem esqueleto parecem travadas | supervisão, AT, família, `/m`, `gestor/pacientes/[id]` | `loading.tsx` por módulo |
| 5 | Consulta mais cara do banco (158 ms, 22 mil chamadas) | `lib/reception-queue/draft-conversation.ts:86` | trocar `LIKE` por `.in()` com a lista de modelos |
| 6 | Links que recarregam a página toda | `app/recepcao/pacientes/[id]/page.tsx:567,570` | `<Link>` |

### Onda 2: telas específicas

| # | O que | Onde | Correção |
|---|---|---|---|
| 7 | Ficha do paciente: cerca de 25 consultas em fila | `app/recepcao/pacientes/[id]/page.tsx:58-334` | `Promise.all` |
| 8 | Agenda do dia: 15 a 20 consultas em fila | `app/recepcao/home-data.ts`, `home-day-sessions.ts`, `home-catalog.ts`, `home-guides.ts` | paralelizar; fila lateral em `Suspense` |
| 9 | Faturamento: uma consulta por sessão | `app/faturamento/overview-data.ts:115,182`, `lib/billing-eligibility.ts` | usar a função em lote `session_notes_pending_status`, com teste |
| 10 | Atendimento espera os indicadores do chatbot (442 ms) | `app/recepcao/atendimento/page.tsx` | carregar ao abrir a aba |
| 11 | Botão "Chegou" demora a responder | `app/recepcao/use-session-row-actions.ts:29` | resposta otimista |
| 12 | Placar de bônus e selo de anamnese enfileiram os cliques | `components/bonus-floating-widget.tsx`, `anamnesis-pending-badge.tsx` | buscar por rota GET ou no servidor |
| 13 | 1ª avaliação carrega a fila duas vezes | `app/supervisao/page.tsx:64-148`, `evaluation-calendar.tsx:561-650` | usar o que veio do servidor |
| 14 | Prontuário busca documentos e plano duas vezes | `app/supervisao/prontuario-unificado/page.tsx:71-287` | unir os blocos |
| 15 | Ficha e agenda do terapeuta em fila | `app/terapeuta/paciente/[patientId]/page.tsx:83-166`, `terapeuta/agenda/page.tsx` | `Promise.all` |
| 16 | Busca do gestor recarrega tudo a cada digitação | `app/gestor/pacientes/page.tsx`, `cadastros/data.ts:60-80` | filtrar no navegador |
| 17 | Telas se atualizam a cada 60 s | `chegadas-list.tsx:361`, `evaluation-calendar.tsx:618` | 5 min, o tempo real já cobre |

### Onda 3: exige migration ou mais cuidado

- 154 regras de acesso (RLS) em 64 tabelas chamam funções linha a linha: envolver em `(select ...)`. Rodar testes de acesso.
- Login conferido várias vezes por clique (`lib/supabase/middleware.ts`, `lib/current-user-menu.ts`, layouts): um helper com `cache()`; `getClaims()` no proxy só com teste do corte das 19h.
- Índices: `messages(sent_at desc)`, `appointments(starts_at)`; remover 6 índices duplicados.
- RH e ponto (outro app, mesmo banco): fotos e arquivos dentro das tabelas (`records` 575 MB). Combinar com quem usa.

### Vai quebrar quando passar de 1.000 linhas (ainda não acontece)

`lib/therapist-patients.ts:25-42`, `app/terapeuta/page.tsx:96`, `lib/patient-metrics.ts:174-195`, `app/recepcao/pacientes/page.tsx:35-79`.

## 2. Funções que existem no código, mas sumiram da tela

Decidir se voltam ou se saem. Não apagar sem decisão.

| Função | Onde |
|---|---|
| Pedir renovação de guia (`AutorizacaoWizard` nunca é mostrado) | `app/recepcao/pacientes/pendencias/autorizacao-wizard.tsx` |
| Lançar, quitar e cancelar cobrança (`ChargesPanel` importado e não mostrado) | `app/recepcao/pacientes/[id]/gestao/charges-panel.tsx` |
| Ativar paciente | `.../[id]/stage-actions.ts:300` |
| Excluir prioridade de avaliação | `app/gestor/configuracoes/prioridades-avaliacao/actions.ts:136` |
| Assinatura de termos pela família: sem link e bloqueada para quem não está logado | `app/assinar/[documentId]` |
| NPS mensal e sincronização do Google Agenda: não aparecem agendados no banco | cron do Supabase |

## 3. Pode excluir com segurança (rodar `typecheck` e `npm test` depois)

**Arquivos (cerca de 2.600 linhas)**
- `components/gestor/gestor-drilldown-drawer.tsx`
- `lib/knowledge-base-data.ts`, `lib/supervisao-knowledge-base-data.ts`, `lib/therapist-knowledge-base-data.ts`
- `public/knowledge-base.json`, `public/supervisao-knowledge-base.json`, `public/therapist-knowledge-base.json`
- `styles/theme.ts`, `public/brand/facaamigos-simbolo-mono-petroleo.svg`
- `_tmp-print-fono.mjs`, `scratch-chatbot-templates.html`, `devout.log`, `deverr.log`
- `.claude/worktrees/agent-a0c451b5065eb04c5`

**Redirecionamentos antigos (só afetam favoritos salvos)**
- `app/gestor/`: `atendimentos`, `equipe`, `convenios`, `protocolos`
- `app/gestor/configuracoes/`: `atendimentos`, `comportamentos`, `especialidades`, `instrumentos`, `intervencoes`, `usuarios`
- `app/gestor/cadastros/`: `instrumentos`, `pacientes`, e só o `page.tsx` de `terapias`
- `app/recepcao/a-autorizar`

**Sobras dentro de arquivos**
- `countOverduePlans` (`lib/pts-pending.ts`), `formatDateTimeDisplay` (`app/gestor/relatorios/actions.ts`), `INITIAL_GREETING_INTENT` (`lib/greeting-pure.ts`)
- Tipos `DisciplineValue`, `FeedbackCategoryKey`, `AnamnesisColumn`
- Imports e variáveis sem uso apontados por `npx tsc --noEmit --noUnusedLocals`, exceto os das funções da seção 2
- `export default` repetido nos modelos de `lib/protocol-templates/`, `GoalForm.tsx`, `MonthlyTabs.tsx`

## 4. Confirmar antes de excluir

**Telas fora do menu** (ver acessos na Vercel e perguntar à equipe)
- `app/gestor/financeiro-hub/*` (parece duplicar o DRE)
- `app/recepcao/whatsapp`, `app/supervisao/lista-espera`, `app/supervisao/reunioes`
- `app/recepcao/pacientes/[id]/rede-externa`, `app/supervisao/pacientes/[id]/anamnese` (manter `tcle/`)
- Rota `app/api/arquivos/anamnese/[requestId]/[slot]`

**Só os testes usam** (apagar junto com o teste)
- Ações ainda expostas: `checkOut` e `getAvailableSlots` (`recepcao/agenda/session-actions.ts`), `getDraftFileUrl`, `getIntakeBatchPdfUrl`, `getIntakeFileUrl`
- Funções em `lib/whatsapp-leads-view.ts` (a produção usa só `formatPhoneDisplay`), `masks.ts`, `pii-mask.ts`, `queue-filters-pure.ts` e outras pequenas em `lib/*-pure.ts`

**Scripts e dependências**
- `scripts/diagnose-twilio-sender.ts`, `fetch-twilio-numbers.ts`, `test-send-*.ts`: avulsos
- `scripts/backfill-*`: apagar se já rodaram
- `@playwright/test` sem uso; `react-window` e `@tanstack/react-virtual` fazem o mesmo

**Banco** (não apagar sem confirmar consumidor externo)
- Visões `v_revenue_per_room_hour`, `v_insurer_concentration`, `v_ltv_months`, `v_payout_ratio`, `v_session_note_sign_duration`, `authorization_documentation_risk`
- Tabela `insurer_procedure_codes`; visões de teste `tap_funky`, `pg_all_foreign_keys`

**Código repetido** (unificar, não é morto): `formatCurrency` (6), `fmtDate` (8), `rollbackInsertedDocument` (4), `coerceString` (4), `initialsOf` (4).
