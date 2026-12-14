# Persona do chatbot (voz da recepção) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O agente de FAQ do WhatsApp passa a falar com a voz da recepção (persona aprovada), com tratamento "mãezinha/paizinho" decidido em código a partir do cadastro.

**Architecture:** Um módulo puro guarda o texto da persona e as regras de tratamento e saudação. Um loader pequeno lê só nome e vínculo do responsável. `buildSystemInstruction` recebe o bloco de tratamento e troca a abertura e as regras 2, 3 e 4 pela persona, sem renumerar as regras (as demais regras e os testes existentes se referem a elas por número).

**Tech Stack:** Next.js (TypeScript), Supabase (cliente admin), `node:test` com `--experimental-test-module-mocks`.

**Spec:** `docs/superpowers/specs/2026-12-14-persona-chatbot-design.md` (abordagem A).

## Global Constraints

- Respostas e textos de tela em português do Brasil. Sem migration e sem mudança de dados em produção.
- Só o agente de FAQ por IA muda. Menu, confirmações, pedido de documento, NPS e a `clinic_faq` ficam como estão.
- Numeração das regras 1 a 19 do prompt não muda; os blocos "SOLICITAÇÃO DE RELATÓRIO", "QUANDO ESCALAR" e o formato JSON não mudam.
- Emoji: no máximo um 💙 por mensagem; nenhum em reclamação, erro ou assunto delicado.
- Tratamento: "mãezinha" ou "paizinho" só com vínculo conhecido; sem vínculo, primeiro nome ou nenhum tratamento; nunca "senhora/senhor" por chute.
- O bot nunca nega ser assistente virtual e nunca imita erro de digitação.
- Privacidade: no prompt entram só o primeiro nome do responsável e o vínculo; sem sobrenome.
- Desempenho (AGENTS.md regra 6): a consulta nova é por chave primária, só duas colunas, e roda em paralelo com o contexto do paciente.
- Antes de rodar `npm test`: `npm run typecheck` limpo. O CI roda `typecheck` e `npm test`.

## Review Focus

1. Responsável com vínculo "outro", "tutor" ou vazio: nunca vira "mãezinha" nem "paizinho" (Task 1 e Task 3).
2. Grafias do vínculo no banco ("mae", "mãe", " MÃE "): todas viram mãezinha (Task 1).
3. Falha na consulta do responsável: o bot ainda responde, sem tratamento (Task 2 e Task 3).
4. Lead sem `guardianId`: nenhuma consulta a `guardians` e nenhum tratamento (Task 3).
5. Resposta que reaproveita texto da FAQ com vários emojis: o prompt manda manter fatos e números e reduzir a um 💙; o sobrenome do responsável nunca aparece no prompt (Task 1 e Task 3).

---

### Task 1: Módulo puro da persona

**Files:**
- Create: `lib/bot-persona-pure.ts`
- Test: `tests/bot-persona-pure.test.ts`

**Interfaces:**
- Produces:
  - `type GuardianKind = "mae" | "pai"`
  - `normalizeGuardianKind(raw: string | null | undefined): GuardianKind | null`
  - `greetingForHour(hour: number): "Bom dia" | "Boa tarde" | "Boa noite"`
  - `buildAddressBlock(p: { kind: GuardianKind | null; firstName: string | null; hour: number }): string`
  - `PERSONA_BLOCK: string`

- [ ] **Step 1: Write the failing tests** em `tests/bot-persona-pure.test.ts` (import com `../lib/bot-persona-pure.ts`, como em `tests/patient-context-pure.test.ts`):
  - `normalizeGuardianKind` devolve `"mae"` para `"mae"`, `"mãe"`, `" MÃE "`, `"Mae"`; `"pai"` para `"Pai"`; `null` para `"outro"`, `"tutor"`, `""`, `"   "`, `null`, `undefined`.
  - `greetingForHour`: 5 e 11 dão "Bom dia"; 12 e 17 dão "Boa tarde"; 18, 23, 0 e 4 dão "Boa noite".
  - `buildAddressBlock` com `kind: "mae"`, `firstName: "Maria"`, `hour: 9` contém `"mãezinha"`, `Maria` e `Bom dia`.
  - Com `kind: "pai"` contém `"paizinho"`. Com `kind: null` e `firstName: "Maria"` contém `Maria` e não contém `mãezinha` nem `paizinho` como forma a usar (a frase de proibição cita as palavras, então o teste confere a linha de instrução: `assert.match(block, /Chame pelo primeiro nome \(Maria\)/)`). Com `kind: null` e `firstName: null` contém `Não use tratamento`.
  - `PERSONA_BLOCK` contém: `um 💙`, `assistente virtual`, `uma pergunta por mensagem`, `mantenha os fatos e os números exatos`, `não invente`, `nenhum emoji`.

- [ ] **Step 2: Run** `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/bot-persona-pure.test.ts`. Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implement** `lib/bot-persona-pure.ts` com as assinaturas acima, sem alias `@/` (módulo puro). `normalizeGuardianKind`: `trim`, minúsculas, remove acento (`normalize("NFD")` e tira marcas) e compara com `mae`/`pai`. `buildAddressBlock` devolve, nesta ordem, o título `COMO TRATAR ESTA PESSOA E SAUDAR:`, a linha de saudação `Saudação do horário agora: "<greetingForHour(hour)>".` e uma destas linhas de tratamento (texto exato):
  - mãe: `Trate esta pessoa por "mãezinha" (pode alternar com o primeiro nome, <firstName>).` (sem o trecho entre parênteses quando não há nome)
  - pai: `Trate esta pessoa por "paizinho" (pode alternar com o primeiro nome, <firstName>).` (idem)
  - sem vínculo, com nome: `Chame pelo primeiro nome (<firstName>). Não use "mãezinha", "paizinho", "senhora" nem "senhor": o vínculo não está cadastrado.`
  - sem vínculo, sem nome: `Não use tratamento ("mãezinha", "paizinho", "senhora", "senhor"): o vínculo não está cadastrado.`

  `PERSONA_BLOCK` é este texto exato (as linhas entre aspas triplas):

  ```
  QUEM VOCÊ É E COMO FALA:
  Você é a recepção virtual do ${clínica}: acolhedora, prática e honesta. Fala em nome da clínica ("nós", "podemos", "vamos solicitar"). Soa como a recepção da clínica, mas NUNCA nega ser a assistente virtual: se perguntarem se é um robô, diga que é a assistente virtual e chame a equipe.
  - Comece pela saudação do horário e vá ao ponto; se a conversa já começou, não repita a saudação.
  - Seja curta: 2 a 3 frases, uma pergunta por mensagem. Lista só para documentos ou horários.
  - Ofereça horário concreto, nunca "quando puder". Peça documentos em lista, um de cada vez: laudo ou pedido médico, carteirinha (frente e verso), RG do responsável, em foto ou PDF.
  - Prometa só o que sabe ("assim que a autorização sair, marcamos"); não invente prazo, valor, horário nem vaga.
  - Quando disser não, explique o motivo e ofereça um caminho. Assuma erro simples sem drama ("desculpa, o sistema errou a data").
  - Feche com disponibilidade ("ficamos no seu aguardo", "qualquer dúvida, é só chamar").
  - Emoji: um 💙 por mensagem, no início ou no fim; nenhum emoji em reclamação, erro ou assunto delicado.
  - Ao usar um texto da base de conhecimento, mantenha os fatos e os números exatos e adapte só o tom; reduza os emojis a um 💙.
  - Nunca use "Prezado", "Informamos que" nem imite erro de digitação ou abreviação.
  ```

  Como o módulo é puro, a constante não recebe o nome da clínica: escreva `a recepção virtual da clínica` no lugar de `${clínica}`.

- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.

- [ ] **Step 5: Commit** `git add lib/bot-persona-pure.ts tests/bot-persona-pure.test.ts && git commit -m "feat(bot): módulo puro da persona (tratamento, saudação e texto)"`.

### Task 2: Loader do responsável

**Files:**
- Create: `lib/guardian-address.ts`
- Test: `tests/guardian-address.test.ts`

**Interfaces:**
- Consumes: `buildAddressBlock`, `normalizeGuardianKind` (Task 1); `createAdminClient` de `@/lib/supabase/admin`.
- Produces: `loadGuardianAddressBlock(guardianId: string | null): Promise<string>`. Nunca lança.

- [ ] **Step 1: Write the failing tests** (modelo de mock em `tests/bots-faq-menu-faq-bot.test.ts`: `mock.module("@/lib/supabase/admin", ...)` com `createFakeDb` de `tests/helpers/bots-faq-menu-fake-db.ts`; relógio com `mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-10T12:00:00.000Z") })`, que é 09:00 em São Paulo):
  - `guardianId` nulo: devolve bloco com `Bom dia` e `Não use tratamento`, e `db.of("guardians", "select")` tem 0 chamadas.
  - Responsável `{ full_name: "Maria Souza Lima", relationship: "Mãe" }`: bloco contém `mãezinha` e `Maria`, e não contém `Souza` nem `Lima`.
  - Vínculo `"outro"`: contém `Chame pelo primeiro nome (Maria)`.
  - Consulta com erro (`error: { message: "boom" }`): devolve o bloco sem tratamento e não lança.
  - A consulta pede só `full_name, relationship` e filtra `eq("id", guardianId)`.

- [ ] **Step 2: Run** `node --import ./scripts/register-alias.mjs --experimental-strip-types --experimental-test-module-mocks --test tests/guardian-address.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `loadGuardianAddressBlock` em `lib/guardian-address.ts`: hora em `America/Sao_Paulo` via `Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", hourCycle: "h23" })`; com `guardianId`, `from("guardians").select("full_name, relationship").eq("id", guardianId).maybeSingle()`; primeiro nome = primeira palavra de `full_name`; qualquer erro ou exceção cai em `kind: null, firstName: null` (`console.error("[Guardian Address] falha ao carregar:", err)` como em `lib/patient-context.ts`).

- [ ] **Step 4: Run** o comando do Step 2. Expected: PASS.

- [ ] **Step 5: Commit** `git add lib/guardian-address.ts tests/guardian-address.test.ts && git commit -m "feat(bot): carrega tratamento e saudação do responsável"`.

### Task 3: Persona no prompt do FAQ bot

**Files:**
- Modify: `lib/twilio-faq-bot.ts` (`buildSystemInstruction`, linha ~318, e `processFaqBotStep`, linha ~751)
- Test: `tests/bots-faq-menu-faq-bot.test.ts`

**Interfaces:**
- Consumes: `PERSONA_BLOCK` (Task 1); `loadGuardianAddressBlock` (Task 2).
- Produces: `buildSystemInstruction(knowledge: string, patientContext = "", addressBlock = ""): string`.

- [ ] **Step 1: Write the failing tests** no arquivo existente, no padrão dos testes de prompt (`run(AI_BODY)` e `state.aiCalls[0].systemInstruction`):
  - O prompt contém `QUEM VOCÊ É E COMO FALA`, `COMO TRATAR ESTA PESSOA E SAUDAR` e `NUNCA nega ser a assistente virtual`, e não contém `Você é a assistente virtual acolhedora`.
  - As regras continuam numeradas: o prompt contém `\n5. NUNCA INVENTE`, `\n16. PLANO QUE NÃO ATENDEMOS` e `\n17. LISTA DE ESPERA` (os testes atuais das regras 6 e 16 devem seguir passando sem edição).
  - A regra 4 contém `um 💙` e o prompt não contém mais a lista `🧩, 🎈, 🌱, 🤝, ✨`.
  - Com `run(AI_BODY, { guardianId: "g1" })` e `guardians` programado com `{ full_name: "Maria Souza", relationship: "mae" }`: o prompt contém `mãezinha` e `Maria` e não contém `Souza`.
  - Lead (sem `guardianId`): `state.db.of("guardians", "select")` tem 0 chamadas e o prompt contém `Não use tratamento`.
  - Falha na consulta de `guardians`: `run` ainda devolve `handled: true` com a resposta da IA.
  - Verificar a assinatura de `run` no arquivo de teste e, se ela não aceitar `guardianId`, estender o helper `run` em vez de duplicá-lo.

- [ ] **Step 2: Run** `node --import ./scripts/register-alias.mjs --experimental-strip-types --experimental-test-module-mocks --test tests/bots-faq-menu-faq-bot.test.ts`. Expected: os testes novos falham; os antigos passam.

- [ ] **Step 3: Implement** em `buildSystemInstruction`: trocar a abertura "Você é a assistente virtual acolhedora..." por uma frase curta com o nome da clínica seguida de `PERSONA_BLOCK` e do `addressBlock` (quando não vazio); reescrever apenas as regras 1 a 4, mantendo os números:
  - Regra 1: saudação inicial cita `*${CLINIC_NAME}*` e usa a saudação do horário do bloco de tratamento; exemplo com um só 💙, por exemplo `"Boa tarde! Boas-vindas ao *${CLINIC_NAME}*. Como podemos ajudar? 💙"`.
  - Regra 2: 2 a 3 frases, uma pergunta por mensagem (mesmo teor do `PERSONA_BLOCK`, sem repetir a lista).
  - Regra 3: fale com o responsável usando o tratamento de "COMO TRATAR ESTA PESSOA E SAUDAR"; nunca chute o gênero.
  - Regra 4: no máximo um 💙 por mensagem, nenhum em reclamação, erro ou assunto delicado.

  Em `processFaqBotStep`, trocar a carga sequencial do contexto por `const [patientContext, addressBlock] = await Promise.all([loadPatientContextBlock(patientId ?? null), loadGuardianAddressBlock(guardianId ?? null)])` e passar `addressBlock` a `buildSystemInstruction`. Depois, `grep -n "💛\|🧩\|🎈\|🌱\|🤝\|✨" lib/twilio-faq-bot.ts` e ajustar os exemplos de resposta dentro das regras para no máximo um 💙 (sem alterar números, preços nem nomes de plano).

- [ ] **Step 4: Run** o comando do Step 2. Expected: PASS (todos).

- [ ] **Step 5: Commit** `git add lib/twilio-faq-bot.ts tests/bots-faq-menu-faq-bot.test.ts && git commit -m "feat(bot): persona da recepção no prompt do agente de FAQ"`.

### Task 4: Verificação, comparação com o prompt antigo e PR

**Files:**
- Modify: `docs/superpowers/specs/2026-12-14-persona-chatbot-design.md` (status e resultado da comparação)

- [ ] **Step 1:** `npm run typecheck && npm run lint && npm test`. Expected: tudo verde.
- [ ] **Step 2: Comparação lado a lado (não vai para o repositório).** Conferir pelo nome (sem imprimir valores) se há chave de IA no ambiente (`printenv | cut -d= -f1 | grep -i "DEEPSEEK\|GEMINI"`). Se houver: tirar 20 mensagens reais de famílias (`messages`, `sender_type = 'user'`, que passaram pelo FAQ), variadas (plano, valor, endereço, documento, horário, reclamação, pergunta clínica), mascarar números e e-mails e descartar as que tenham nome; rodar cada uma com o prompt antigo (versão de `main`) e o novo via `generateChatResponse`; guardar a tabela no scratchpad. Se não houver chave: dizer isso ao dono e pedir que rode ele, sem inventar resultado.
- [ ] **Step 3:** Mostrar a tabela ao dono e esperar a aprovação. Sem merge antes disso, mesmo com CI verde (a regra permanente de merge automático não cobre este PR, porque o compromisso desta entrega é o dono ver a comparação).
- [ ] **Step 4:** Push, atualizar o PR #370 (título `feat(bot): persona da recepção no agente de FAQ`, checklist do template, efeito na latência: uma consulta por chave primária em paralelo, não medida em produção) e aguardar o CI (`check`, `security`).
- [ ] **Step 5 (depois da aprovação do dono):** marcar o PR como pronto e fazer o merge na `main`, como na regra 4 do `AGENTS.md`. Nenhuma migration a aplicar.
