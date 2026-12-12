# Padronização visual do sistema: design

Data: 12/12/2026. Status: aguardando aprovação do dono. Tamanho: projeto (várias ondas, um PR por onda).

## Intenção

Ao passar de uma tela ou módulo para outro, o sistema parece feito por mãos diferentes. O operador perde a sensação de "um sistema só", e isso contraria a regra 5 do `AGENTS.md` (fluidez, curva de aprendizado baixa). A marca já está definida em `DESIGN.md` e `app/globals.css`; o problema é que as telas não a seguem por igual.

## O que foi medido (código, 12/12/2026)

| Achado | Número |
|---|---|
| Famílias de cor crua do Tailwind em uso | 16 (slate 730, emerald 313, amber 306, gray 232, rose 209, red 129, indigo 103, neutral 68, teal 65, blue 50, pink 44, purple 33, sky 25, orange 15…) |
| Usos de cor crua (`bg/text/border-<cor>-<n>`) | ≈ 2.000 (Gestor ≈ 510, Recepção ≈ 480, Supervisão ≈ 270, Família ≈ 50, Terapeuta ≈ 80) |
| `<button>` sem a classe `.btn` | 623 de 861 |
| `<input>/<select>/<textarea>` sem a classe `.input` | ≈ 457 |
| Cartões feitos "na mão" (`bg-white` + borda/sombra) | ≈ 136, contra 235 usos de `.card` |
| Tamanho de título (`h1`/`h2`) | 7 tamanhos diferentes (`text-sm` a `text-3xl`) |
| Hex fixos em `.tsx` | ≈ 153 |

Correção do que eu disse antes (1): os cantos **não** são o maior problema. O tema já remapeia `rounded-md` para 14px e `rounded-lg` para 24px. O que destoa de verdade é **cor**, **botão e campo feitos à mão**, **cartão feito à mão** e **tamanho de título**.

Correção (2): a cor de ação primária **já é o petróleo `#065264`** (trocada do rosa em 16/09/2026, conforme o comentário no topo de `globals.css`). O `DESIGN.md` ainda descreve o rosa como primário, ou seja, está desatualizado. O rosa foi **retirado da interface em 12/12/2026**, a pedido do dono (status "em atendimento" passou a petróleo; logo e arquivos de `brand/` ficam como estão). Onde este documento disser "rosa", leia "petróleo". Sincronizar o `DESIGN.md` com o `globals.css` é a primeira tarefa da Onda 0.

Achado (3), **a decidir**: classes `bg-accent`, `bg-accent-100`, `text-accent-700` etc. **não geram CSS**, porque `--color-accent*` está em `:root` mas não em `@theme inline`. Há ≈ 52 usos de `bg-accent` hoje que não pintam nada (provado compilando o Tailwind). Registrar `accent` no tema corrige isso, mas muda o visual desses 52 pontos, então fica como decisão do dono, na Task 4 da Onda 0. Enquanto isso, o código novo usa os tokens que funcionam (`chart`, `chart-soft`, `chart-strong`, que apontam para o petróleo).

Já existe e será mantido: `PageHeader` único, classes `.btn-primary/secondary/ghost/gold`, `.input`, `.card`, `.tag`, `.tag-status`, `.dialog`, `.table` e os tokens `paper/ink/status-*` em `globals.css`.

## Objetivos

1. Uma só paleta: marca (rosa, teal, âmbar), neutros quentes e cores de status. Nenhuma cor crua do Tailwind nas telas.
2. Botão, campo, cartão, selo (tag) e diálogo vêm sempre das mesmas classes.
3. Título de página segue um único padrão (`PageHeader`).
4. A inconsistência não volta: o CI barra o desvio novo.
5. Nenhuma mudança de fluxo, texto ou dado. É só aparência.
6. **"Dia zero" (pedido de 12/12/2026):** além de padronizar, levar menus, submenus, quadros (KPIs), heróis, estados vazios, carregando e erro ao mesmo nível de qualidade, como se o sistema fosse desenhado hoje: padrão de tela "App Shell" (menu, filtros, tabela, painel de detalhe), alta densidade com alvos de 44 px, foco visível, `prefers-reduced-motion`, rótulo visível em todo campo, erro que diz o que fazer, `loading.tsx` e `error.tsx` em toda rota principal.
7. **Nada quebra:** nenhuma função, rota, permissão, texto de negócio ou dado muda. Cada PR é auditável como "só `className` e marcação visual".

## Fora do escopo

- Mudar fluxos, permissões, textos de negócio ou dados. Menus e quadros mudam de **aparência e consistência**, não de destino nem de quem os vê.
- Mudar a marca, a fonte ou o fundo claro do operador.
- O "hero" escuro do portal da família continua como está (decisão registrada no `DESIGN.md`).
- Dark mode.

## O que seria fracasso mesmo "funcionando"

- Status mudar de significado ao trocar de cor (ex.: um aviso virar vermelho de erro).
- Texto perder contraste AA.
- Alvo de toque ficar menor que 44 px (Fitts).
- Tela mudar de lugar ou de comportamento.

## Abordagens consideradas

- **A. Busca e troca classe por classe.** Rápida, mas não impede o desvio de voltar.
- **B. Fundação, trava no CI, ondas por módulo (escolhida pelo dono).**
- **C. Remapear os nomes do Tailwind globalmente.** Esconde o problema e deixa os nomes enganosos.

### Ajuste à abordagem B (minha decisão, a skill `impeccable extract` recomenda)

Eu havia proposto criar componentes React `Button`, `Input`, `Card`. Ao ler o código, o sistema de componentes **já existe como classes CSS** (`.btn`, `.input`, `.card`, `.tag`, `.dialog`) e é usado 235 vezes só em `.card`. Criar uma segunda camada em React duplicaria a fonte da verdade. Então a fundação será:

- completar o que falta nas classes existentes (ver abaixo);
- só criar um componente React onde houver lógica (ex.: `Field` com rótulo, ajuda e erro, usado 3+ vezes com a mesma intenção).

## Plano de execução

### Onda 0: fundação e trava (um PR, sem mexer em tela de módulo)

1. **Tabela de equivalência de cor** (a decisão central, ver abaixo), registrada no `DESIGN.md`.
2. **Tokens e classes que faltam** em `globals.css`: variações de tamanho (`.btn-sm`), botão destrutivo (`.btn-danger`), selos por status, rótulo/ajuda/erro de campo, escala de título (`h1`, seção, cartão).
3. **Verificador** `scripts/check-ui-tokens.mjs`, ligado ao `npm test`/CI: conta cor crua, hex fixo, `<button>`/campo sem classe e título fora do padrão. Usa **catraca** (baseline por pasta): o número só pode cair, nunca subir. Assim o CI passa hoje e a dívida só diminui.
4. **Script de migração** de cor (`scripts/migrate-ui-colors.mjs`), para a troca mecânica de classes.

### Ondas 1 a 5: migração (um PR por módulo, CI verde; merge só após a aprovação deste documento)

1. Recepção
2. Supervisão
3. Terapeuta
4. Gestor (maior; pode virar dois PRs)
5. Faturamento, Financeiro, Família, AT e páginas públicas (`assinar`, `login` etc.)

Em cada onda: troca de cor pela tabela, botão e campo para as classes, cartão artesanal para `.card`, título para `PageHeader`. Ao fechar o módulo, a baseline dele vai a zero e o verificador passa a ser estrito ali.

### Ondas 6 e 7: o que só existe no "dia zero" (um plano próprio cada)

- **Onda 6, navegação:** os 7 componentes de menu (`recepcao-nav`, `gestor-nav`, `supervisao-header`, `terapeuta-bottom-nav`, `at-nav`, `sub-nav`, `nav-group-dropdown`) passam a seguir um só padrão visual e de teclado. Mesmos destinos, mesmas permissões.
- **Onda 7, quadros e estados:** KPI com comparativo compacto (regra 1 do `AGENTS.md`) num só componente visual, estados vazio/carregando/erro padronizados. Hoje há 27 `loading.tsx` e 2 `error.tsx` para 142 páginas (o Gestor tem 50 páginas e nenhum `error.tsx`).

### Tabela de equivalência de cor (proposta, minhas decisões)

| Hoje | Vira | Motivo |
|---|---|---|
| `slate/gray/neutral/stone-*` | neutros quentes da marca (`paper`, `ink`, `neutral-*`) | a marca usa fundo quente `#F7F5F2`; cinza frio destoa |
| `emerald/green-*` | `status-positive` (+ `-soft`, `-text`) | sucesso/confirmado |
| `amber/yellow/orange-*` | `status-pending` | pendente/atenção |
| `rose/red-*` | `status-negative` | erro/falta/recusa |
| `pink-*` | já eliminado | rosa retirado em 12/12/2026 |
| `teal/cyan-*` | `teal` da marca | realizada/concluído |
| `indigo/blue/sky/purple/violet-*` | **neutro** quando decorativo; **teal** quando informativo | a marca não tem azul/roxo |

Regra de decisão: a cor segue o **significado**, não o tom. Um verde decorativo vira neutro; um verde que quer dizer "ok" vira `status-positive`.

## Leis de UX aplicadas

- **Jakob e Proximidade:** mesmo controle com a mesma cara em todo módulo; o operador reconhece sem aprender de novo.
- **Von Restorff:** o petróleo é só a ação principal; cor de status só para status. Nada de destaque decorativo.
- **Hick:** uma ação primária por tela; secundárias em `.btn-secondary`/`.btn-ghost`.
- **Fitts:** `.btn` e `.input` com no mínimo 44 px de altura de toque.
- **Miller e Proximidade:** cartões com o mesmo padding (20px) e espaçamento (24px) entre blocos.
- **Doherty:** estado de envio e `loading` mantidos como estão; nada é removido.
- **Tesler:** a complexidade fica nos tokens e no CI, não na cabeça do desenvolvedor nem do operador.
- Contraste AA conferido para cada par de cor da tabela.

## Restrições

- Regra 5 do `AGENTS.md`: cada PR de tela traz o checklist (cliques da tarefa principal, ação primária, o que foi removido ou escondido). Aqui os cliques não mudam.
- Regra 6: efeito na latência é nulo (só classes CSS); será dito em cada PR.
- Regra 4: merge automático só com `typecheck` e `npm test` verdes. Nunca desativar teste.
- Este ambiente não tem Supabase. Não dá para abrir telas com dado real. Verificação: typecheck, testes, o verificador novo e capturas (Playwright) das telas que renderizam sem dado. Cada PR lista o que precisa do olho do dono em produção.

## Deixado para quem executa

- Nome exato das novas classes, desde que sigam o padrão atual de `globals.css`.
- Ordem das telas dentro de cada onda.
- Se o Gestor vira um ou dois PRs.

## Riscos

- Troca de cor altera a leitura de status se for feita sem olhar o significado. Mitigação: tabela por significado e revisão por amostra de captura antes/depois em cada onda.
- Mudança grande em muitos arquivos gera conflito com outras sessões. Mitigação: ondas por módulo, PRs curtos, merge rápido.

## Ferramentas

Skills instaladas neste projeto (em `.claude/skills` e `.agents/skills`): `ui-ux-pro-max` (nextlevelbuilder, 506 mil instalações) e `impeccable` (pbakaus, 480 mil). A skill `impeccable` também fornece `impeccable detect`, que pode complementar o verificador.
