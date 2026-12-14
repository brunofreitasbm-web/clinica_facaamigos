# Padronização visual, Onda 0 (fundação e trava) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar a fundação que permite padronizar o visual do sistema inteiro sem quebrar função: verificador com catraca no CI, tradutor de cores cruas para tokens da marca, classes CSS que faltam e `DESIGN.md` sincronizado com `globals.css`.

**Architecture:** Funções puras em `lib/ui-audit/` (varredura, catraca, mapa de cores) testadas com `node:test`, como o resto do projeto. Um teste `tests/ui-ratchet.test.ts` roda a varredura no repositório e compara com `scripts/ui-baseline.json`; como `npm test` já roda no CI, nenhum workflow muda. Scripts `.mts` em `scripts/` aplicam a migração de cor e regravam a baseline. Esta onda **não altera nenhuma tela**.

**Tech Stack:** TypeScript (Node `--experimental-strip-types`), `node:test`, Tailwind v4 (`@theme inline` em `app/globals.css`).

**Spec:** `docs/superpowers/specs/2026-12-12-padronizacao-visual-design.md` (aprovação do dono pendente; **não implementar antes dela**).

## Global Constraints

- Comando de teste do CI: `npm test` (`node --import ./scripts/register-alias.mjs --experimental-strip-types --experimental-test-module-mocks --test tests/*.test.ts`) e `npm run typecheck`. Nunca pular, desabilitar ou rebaixar teste.
- Testes importam com caminho relativo e extensão: `../lib/ui-audit/scan.ts`.
- Cor de ação primária é o **petróleo `#065264`** (`--color-accent`). O rosa não existe mais na interface.
- **Cuidado:** `bg-accent*`, `text-accent*` e `border-accent*` **não geram CSS** hoje (`--color-accent*` não está em `@theme inline`). Até a Task 4 decidir isso, usar `chart`, `chart-soft`, `chart-strong` ou `status-*`.
- Alvo de toque mínimo 44 px; exceção documentada: `.btn-sm` (36 px, só em linha de tabela e barra de ferramentas, com no mínimo 8 px de espaço entre alvos, WCAG 2.2 AA exige 24 px).
- Proibido hex novo em rota; cor nova entra primeiro como token em `app/globals.css`.
- Textos em português do Brasil. Nada de mudança de rota, permissão, texto de negócio ou dado.
- `AGENTS.md` regra 6: este PR não altera tela nem consulta, efeito na latência nulo (será dito no PR). Regra 4: merge só com CI verde **e** após a aprovação do dono.
- Antes de escrever código de Next.js, ler o guia relevante em `node_modules/next/dist/docs/` (aviso do `AGENTS.md`); esta onda quase não toca Next, só `app/globals.css`.

## Review Focus

1. Classe montada dentro de expressão (`cond ? "bg-red-500" : "bg-green-500"`, `cn(...)`, template string): a varredura tem de achar o token em qualquer lugar do arquivo, não só em `className="..."` (teste na Task 1).
2. Classes de cor fora de `.tsx`: `lib/appointment-status-style.ts` e similares devolvem classes; a varredura cobre `lib/**/*.ts` (Task 1 e Task 2).
3. Hex que não pode virar token (PDF do `react-pdf` não lê variável CSS): precisa de isenção explícita com motivo, `ui-exempt: <motivo>` na mesma linha ou na anterior (Task 1).
4. `<button>` ou campo multilinha com `className={...}` contendo `btn`/`input` via variável: não pode virar falso positivo que trave o CI (Task 1).
5. Duas PRs paralelas alterando a baseline: a catraca só falha quando a contagem **sobe**; cair não exige regravar (Task 2).

---

### Task 1: Varredura de violações (`scanSource`)

**Files:**
- Create: `lib/ui-audit/scan.ts`
- Test: `tests/ui-audit-scan.test.ts`

**Interfaces:**
- Produces: `export type UiViolationKind = "raw-color" | "hex-color" | "bare-button" | "bare-field"`; `export interface UiViolation { kind: UiViolationKind; line: number; text: string }`; `export function scanSource(source: string): UiViolation[]`.

Regras (`line` é 1-based; `text` é o trecho achado):
- `raw-color`: token `[variante:]*(bg|text|border|ring|divide|outline|fill|stroke|decoration|from|via|to|shadow)-<família>-<tom>[/<n>]` com família em `slate gray zinc stone red orange amber yellow lime green emerald cyan sky blue indigo violet purple fuchsia pink rose` e tom em `50 100 200 300 400 500 600 700 800 900 950`. `neutral`, `teal`, `accent` e `status-*` **não** contam (já são da marca).
- `hex-color`: `#` seguido de 6 dígitos hex, em qualquer lugar do arquivo.
- `bare-button`: tag de abertura `<button ...>` (lida até o primeiro `>` fora de chaves `{}`) cuja parte `className` não contém `btn` nem uma expressão `{...}` (expressão = não dá para saber, não conta).
- `bare-field`: `<input`, `<select` ou `<textarea` com a mesma lógica, usando `input` no lugar de `btn`; ignora `type="hidden|checkbox|radio|file|range"`.
- Isenção: linha com `ui-exempt:` ou cuja linha anterior tenha `ui-exempt:` não gera violação.

- [ ] **Step 1: Escrever os testes que falham** em `tests/ui-audit-scan.test.ts`, com estes casos e asserções:
  - `scanSource('<div className="bg-slate-100 text-slate-700">')` devolve 2 itens `raw-color`, `line: 1`, `text` iguais a `bg-slate-100` e `text-slate-700`.
  - `scanSource('<div className={ok ? "bg-emerald-500" : "bg-rose-500"}>')` devolve 2 `raw-color` (Review Focus 1).
  - `scanSource('<div className="hover:bg-slate-50/60 bg-neutral-100 text-ink bg-status-positive-soft border-teal-300">')` devolve exatamente 1 `raw-color` (`hover:bg-slate-50/60`).
  - `scanSource('const c = "#f0196b";')` devolve 1 `hex-color`; com `// ui-exempt: react-pdf não lê var CSS` na linha anterior devolve `[]` (Review Focus 3).
  - `scanSource('<button type="button" onClick={x}>Salvar</button>')` devolve 1 `bare-button`; `<button className="btn btn-primary">` e `<button className={cls}>` devolvem `[]` (Review Focus 4); tag em 3 linhas com `className="btn"` na segunda devolve `[]`.
  - `scanSource('<input type="text" />')` devolve 1 `bare-field`; `<input type="hidden" />`, `<input className="input" />` e `<select className="input input-sm">` devolvem `[]`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/ui-audit-scan.test.ts`. Expected: FALHA, módulo `scan.ts` não existe.
- [ ] **Step 3: Implementar `scanSource(source: string): UiViolation[]`** em `lib/ui-audit/scan.ts`. Abordagem: expressão regular global para `raw-color` e `hex-color` sobre o texto inteiro, convertendo o índice em número de linha; para `bare-*`, localizar `<button|<input|<select|<textarea` e ler a tag de abertura contando chaves até o `>` de profundidade 0; aplicar a isenção por linha ao final.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Expected: PASS em todos os casos.
- [ ] **Step 5: Commit.** `git add lib/ui-audit/scan.ts tests/ui-audit-scan.test.ts && git commit -m "feat(ui-audit): varredura de cor crua, hex e controles sem classe"`.

### Task 2: Catraca e baseline no CI

**Files:**
- Create: `lib/ui-audit/ratchet.ts`, `scripts/ui-audit.mts`, `scripts/ui-baseline.json` (gerado)
- Modify: `package.json` (scripts `ui:audit` e `ui:baseline`)
- Test: `tests/ui-ratchet.test.ts`

**Interfaces:**
- Consumes: `scanSource`, `UiViolationKind` da Task 1.
- Produces: `export type Counts = Record<string, Record<UiViolationKind, number>>` (chave = módulo); `export function moduleOf(relPath: string): string`; `export function countViolations(files: { path: string; source: string }[]): Counts`; `export function regressions(current: Counts, baseline: Counts): string[]`.

`moduleOf`: `app/recepcao/x/y.tsx` → `recepcao`; `app/page.tsx` → `app-raiz`; `components/a.tsx` → `components`; `lib/b.ts` → `lib`. Arquivos varridos: `app/**/*.tsx`, `components/**/*.tsx`, `lib/**/*.{ts,tsx}`, excluindo `lib/ui-audit/**`.

- [ ] **Step 1: Testes que falham** em `tests/ui-ratchet.test.ts`:
  - `moduleOf("app/recepcao/pacientes/page.tsx") === "recepcao"`; `moduleOf("app/page.tsx") === "app-raiz"`; `moduleOf("components/ui/empty-state.tsx") === "components"`; `moduleOf("lib/appointment-status-style.ts") === "lib"` (Review Focus 2).
  - `regressions({ recepcao: { "raw-color": 5, ... } }, { recepcao: { "raw-color": 4, ... } })` devolve 1 mensagem contendo `recepcao` e `raw-color`; contagem menor ou igual devolve `[]` (Review Focus 5); módulo novo ausente da baseline conta como baseline zero.
  - Teste de repositório: ler os arquivos reais, `countViolations`, ler `scripts/ui-baseline.json`, e `assert.deepEqual(regressions(atual, baseline), [])` com mensagem "Cor crua, hex ou controle sem classe novo. Use token/classe do DESIGN.md ou `ui-exempt: <motivo>`".
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/ui-ratchet.test.ts`. Expected: FALHA (módulo e baseline inexistentes).
- [ ] **Step 3: Implementar as três funções** em `ratchet.ts` e o script `scripts/ui-audit.mts`: sem argumento imprime a tabela módulo × tipo (e o total); com `--write-baseline` grava `scripts/ui-baseline.json` (chaves ordenadas, para diff estável). Adicionar em `package.json`: `"ui:audit": "node --import ./scripts/register-alias.mjs --experimental-strip-types scripts/ui-audit.mts"` e `"ui:baseline": "npm run ui:audit -- --write-baseline"`.
- [ ] **Step 4: Gerar a baseline e rodar tudo.** Run: `npm run ui:baseline && npm test`. Expected: baseline criada com os números do estado atual (≈ 2.000 `raw-color`) e a suíte inteira PASS. Conferir se os totais batem com as medições do spec (±10%); se destoarem muito, investigar a regra antes de seguir.
- [ ] **Step 5: Commit.** `git add lib/ui-audit scripts/ui-audit.mts scripts/ui-baseline.json package.json tests/ui-ratchet.test.ts && git commit -m "feat(ui-audit): catraca no CI com baseline por módulo"`.

### Task 3: Tradutor de cor crua para token da marca

**Files:**
- Create: `lib/ui-audit/color-map.ts`, `scripts/ui-migrate-colors.mts`
- Test: `tests/ui-color-map.test.ts`

**Interfaces:**
- Produces: `export function mapColorClass(token: string): string | null` (preserva variantes `hover:`/`md:` e sufixo `/50`; `null` = não mapear, fica para decisão manual); `export function migrateSource(source: string): { output: string; mapped: number; unmapped: string[] }`.

Regras de tradução (cor segue o significado; `P` = prefixo `bg|text|border|ring|divide|outline|fill|stroke`):
- Neutros `slate gray zinc stone`: em `text`, tons 950/900/800 → `text-ink`; 700/600 → `text-ink-soft`; 500/400/300 → `text-ink-faint` (contraste AA); 200/100/50 → `null` (texto claro sobre fundo escuro). Nos demais prefixos, mesmo tom em `neutral` (50→100, 950→900).
- Positivo `emerald green lime`: `bg` 50–200 → `bg-status-positive-soft`; 300–600 → `bg-status-positive`; 700–950 → `bg-status-positive-text`; `text` 400–950 → `text-status-positive-text`, 50–300 → `null`; demais prefixos → `P-status-positive`.
- Pendente `amber yellow orange` → `status-pending`; negativo `red rose` → `status-negative`; mesmas faixas do positivo.
- `pink`: eliminado do código em 12/12/2026. Continua na lista de famílias cruas da varredura, para o CI barrar o rosa se voltar; o tradutor devolve `null` para ele.
- Informativo `blue sky cyan indigo violet purple fuchsia`: `bg` 50–200 → `bg-teal-100`; `text` 600–950 → `text-teal-800`; `border` 50–400 → `border-teal-300`; qualquer outra combinação → `null` (fundo sólido azul costuma ser botão primário, decisão manual).
- Qualquer token que não seja família crua (`text-sm`, `bg-accent`, `bg-neutral-100`, `border-teal-300`) → `null`.

- [ ] **Step 1: Testes que falham** em `tests/ui-color-map.test.ts` com igualdades exatas: `mapColorClass("text-slate-900") === "text-ink"`; `"text-slate-600" → "text-ink-soft"`; `"text-slate-400" → "text-ink-faint"`; `"text-slate-100" → null`; `"bg-slate-50" → "bg-neutral-100"`; `"border-gray-200" → "border-neutral-200"`; `"bg-slate-950" → "bg-neutral-900"`; `"bg-emerald-50" → "bg-status-positive-soft"`; `"bg-emerald-500" → "bg-status-positive"`; `"bg-green-700" → "bg-status-positive-text"`; `"text-emerald-600" → "text-status-positive-text"`; `"text-emerald-200" → null`; `"border-green-300" → "border-status-positive"`; `"bg-amber-100" → "bg-status-pending-soft"`; `"text-rose-700" → "text-status-negative-text"`; `"bg-pink-50" → null`; `"bg-indigo-50" → "bg-teal-100"`; `"text-indigo-700" → "text-teal-800"`; `"bg-blue-600" → null`; `"hover:bg-slate-100/50" → "hover:bg-neutral-100/50"`; `"text-sm" → null`; `"bg-accent" → null`. E `migrateSource('<p className="text-slate-700 bg-blue-600 text-sm">')` devolve `output` com `text-ink-soft bg-blue-600 text-sm`, `mapped: 1`, `unmapped: ["bg-blue-600"]`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/ui-color-map.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar `mapColorClass` e `migrateSource`** em `color-map.ts`, com a tabela de regras acima em dados (não em `if` encadeado). Criar `scripts/ui-migrate-colors.mts <caminho...>`: aplica `migrateSource` nos arquivos dados, regrava só os que mudaram e imprime `mapped` e a lista `unmapped` por arquivo.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando, depois `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add lib/ui-audit/color-map.ts scripts/ui-migrate-colors.mts tests/ui-color-map.test.ts && git commit -m "feat(ui-audit): tradutor de cor crua para token da marca"`.

### Task 4: Classes CSS que faltam e acessibilidade base

**Files:**
- Modify: `app/globals.css` (junto de `.btn-*`, `.field`, `.tag-*` e do bloco `@media (prefers-reduced-motion)` existentes)
- Test: `tests/ui-tokens-static.test.ts`

**Interfaces:**
- Produces (classes): `.btn-sm`, `.btn-danger`, `.tag-positive`, `.tag-pending`, `.tag-negative`, `.tag-info`, `.field-hint`, `.field-error`.

- [ ] **Step 1: Teste estático que falha** em `tests/ui-tokens-static.test.ts`: ler `app/globals.css` e afirmar, por expressão regular, que existem as 8 classes acima; que `.btn-sm` tem `min-height: 36px`; que `.btn-danger` usa `var(--color-status-negative)`; que `.tag-positive` usa `--color-status-positive-soft` e `--color-status-positive-text`; que existe `:focus-visible` global com `outline` e que o bloco `@media (prefers-reduced-motion: reduce)` zera `transform` em `.btn` e `.card`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/ui-tokens-static.test.ts`. Expected: FALHA.
- [ ] **Step 3: Implementar em `app/globals.css`**, só com variáveis existentes (nada de hex novo). **Decisão do dono pendente:** registrar `--color-accent` e `--color-accent-100..900` em `@theme inline` (faz os ≈ 52 `bg-accent` existentes passarem a pintar petróleo). Se aprovado, incluir o registro e um teste que compila o Tailwind e confirma que `bg-accent` gera CSS; se não, usar `chart*` nas classes novas: `.btn-sm` (compacto, 36 px, pílula); `.btn-danger` (fundo `--color-status-negative`, texto branco, mesmo hover/active dos demais); `.tag-positive/-pending/-negative/-info` (par `-soft` / `-text` de cada status; `info` usa `--color-teal-100` / `--color-teal-800`); `.field-hint` (texto auxiliar `--color-ink-faint`) e `.field-error` (`--color-status-negative-text`, com espaço reservado para não deslocar o layout); anel de foco global `:focus-visible` (`outline: 2px solid var(--color-accent)`, `outline-offset: 2px`) onde ainda não houver; reduced-motion sem `transform` em `.btn` e `.card`.
- [ ] **Step 4: Rodar e ver passar**, depois `npm run typecheck` e `npm run build` (o CSS tem de compilar). Expected: PASS e build sem erro.
- [ ] **Step 5: Commit.** `git add app/globals.css tests/ui-tokens-static.test.ts && git commit -m "feat(ui): classes de botão, selo e campo que faltavam; foco e movimento reduzido"`.

### Task 5: Sincronizar o `DESIGN.md` com o `globals.css`

**Files:**
- Modify: `DESIGN.md`
- Test: `tests/design-md-sync.test.ts`

- [ ] **Step 1: Teste que falha** em `tests/design-md-sync.test.ts`: ler `app/globals.css` e `DESIGN.md`; extrair o valor de `--color-petroleo` (`#065264`) e afirmar que o front matter do `DESIGN.md` tem `petroleo: "#065264"` e que o texto contém a seção "Equivalência de cor" e a frase "cor crua do Tailwind".
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --import ./scripts/register-alias.mjs --experimental-strip-types --test tests/design-md-sync.test.ts`. Expected: FALHA.
- [ ] **Step 3: Editar o `DESIGN.md`:** (a) front matter: adicionar `petroleo`, `petroleo-hover`, `petroleo-active` e deixar claro que o accent de ação é o petróleo; (b) "Key Characteristics", "Primary" e "Status": trocar "rosa como ação" por petróleo e registrar o rosa como cor de status "em atendimento" e de assinatura; (c) nova seção "Equivalência de cor" com a tabela do spec; (d) em "Don't": proibido cor crua do Tailwind e `<button>`/campo sem `.btn`/`.input`, citando o `npm run ui:audit`; (e) manter o aviso de que o hero do portal da família é o único fundo escuro.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando, depois `npm test` e `npm run typecheck` completos. Expected: tudo PASS.
- [ ] **Step 5: Commit, push e PR.** `git add DESIGN.md tests/design-md-sync.test.ts && git commit -m "docs(design): sincroniza DESIGN.md com o petróleo e a equivalência de cor"`; `git push`; atualizar o PR com o checklist da regra 5 (cliques: não muda; ação primária: não muda; removido ou escondido: nada) e "latência: sem efeito, nenhuma tela ou consulta alterada".

---

## Ondas 1 a 7 (planos próprios, escritos quando cada uma começar)

Cada onda gera o seu plano a partir de `npm run ui:audit` (números reais por arquivo) e segue este modelo de tarefas, um PR por módulo:

1. **Cor:** `scripts/ui-migrate-colors.mts` sobre o módulo; revisar a lista `unmapped` e decidir cada caso pelo significado.
2. **Controles:** `<button>` → `.btn` + variante; campos → `.input` dentro de `.field` com rótulo visível, `.field-hint` e `.field-error`; cartão feito à mão → `.card`.
3. **Cabeçalho:** `<h1>` cru → `PageHeader`.
4. **Estados:** `loading.tsx` e `error.tsx` onde faltarem (sem esconder erro: mensagem com a próxima ação).
5. **Trava:** baseline do módulo vai a **zero** em `scripts/ui-baseline.json`.
6. **Prova:** `npm test`, `npm run typecheck`, `npm run build`, capturas Playwright das telas que renderizam sem dados (antes e depois) e `impeccable detect --json --changed`; PR lista o que precisa do olho do dono em produção.

| Onda | Escopo | Plano |
|---|---|---|
| 1 | Recepção (21 páginas) | próprio |
| 2 | Supervisão (20) | próprio |
| 3 | Terapeuta (28, mobile-first, `terapeuta-bottom-nav`) | próprio |
| 4 | Gestor (50; provavelmente 2 PRs) | próprio |
| 5 | Faturamento, Financeiro, Família, AT, páginas públicas e `components/` compartilhados | próprio |
| 6 | Navegação: 7 componentes de menu num só padrão visual e de teclado, mesmos destinos e permissões | próprio |
| 7 | Quadros (KPI com comparativo compacto, regra 1) e estados vazio/carregando/erro | próprio |

## Self-review

- **Cobertura do spec:** tokens e classes (Task 4), trava no CI (Tasks 1–2), tabela de cor (Task 3), `DESIGN.md` sincronizado (Task 5); ondas por módulo e "dia zero" (tabela acima); contraste AA, 44 px e foco (Task 4).
- **Tipos consistentes:** `UiViolationKind` definido na Task 1 e usado nas Tasks 2 e 3; `Counts`, `moduleOf`, `countViolations`, `regressions` só na Task 2; `mapColorClass` e `migrateSource` só na Task 3.
- **Proporção:** o plano só decide interfaces, regras e asserções; os corpos das funções ficam com quem implementa.
- **Lacuna conhecida:** a Onda 0 não prova nada visual (não altera tela). A prova visual começa na Onda 1.
