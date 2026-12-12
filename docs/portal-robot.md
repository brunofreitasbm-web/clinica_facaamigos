# Robô de autorização no portal do plano

Automatiza a etapa 2 da linha do tempo da **Fila de entrada** (antiga Autorizações) ("Guia enviada ao
plano"). Em vez de sair do sistema para preencher o portal do convênio, a
recepção clica em **Enviar pelo robô** no cartão da etapa 2. Um agente instalado
num computador da clínica preenche o portal, anexa o laudo, para no resumo e
espera a recepção **confirmar na própria tela do CRM**. Só então clica em
Autorizar e devolve o resultado (status do portal, nº da guia do prestador e o
print da tela). A etapa 2 é marcada sozinha.

Primeiro portal suportado: **Conecta Saúde (Benner) — IASEP**, guia SP/SADT eletiva.

## Por que um agente local

O CRM roda na Vercel, que não abre navegador. O preenchimento do portal precisa
de um navegador de verdade (Playwright/Chromium). Por isso o robô roda num
computador da clínica e **é ele quem chama o CRM** (nenhuma porta aberta na
rede da clínica). A senha do portal fica só no `.env` desse computador.

```
Recepção (CRM, navegador)          CRM (Vercel + Supabase)                Agente (PC da clínica)
 "Enviar pelo robô"  ───────────▶  portal_robot_jobs: na_fila
                                   ◀── POST /api/portal-robot/claim ────  reserva o pedido, baixa o laudo
                                   ◀── POST /api/portal-robot/progress ─  passos 1..5 no portal
 vê o resumo, "Confirmar envio" ─▶  status: confirmado  ── progress ──▶  clica em Autorizar
                                   ◀── POST /api/portal-robot/result ───  enviado + print
 etapa 2 marcada                   registration_drafts.guide_sent_at
```

## O que entrou no código

| Arquivo | O quê |
|---|---|
| `supabase/migrations/20261106120000_portal_robot.sql` | Tabelas `portal_robot_jobs`, `portal_robot_agents`, `portal_robot_professionals`, RLS e a função `claim_portal_robot_job` (reserva atômica + recuperação de agente que parou). |
| `lib/portal-robot-pure.ts` + `tests/portal-robot-pure.test.ts` | Validação do pedido (CID-10, CBO, terapias), mês de referência, transições de status. |
| `lib/portal-robot.ts` | Autenticação do agente por token, link temporário do laudo, upload do print, marcação da etapa 2. |
| `app/api/portal-robot/{claim,progress,result}/route.ts` | Rotas que o agente chama. |
| `lib/supabase/middleware.ts` | `/api/portal-robot` entra nas rotas públicas (o agente não tem cookie; autentica por token e recebe 401 sem ele). |
| `app/recepcao/pacientes/pendencias/portal-robot-actions.ts` | Server actions da tela (pedir, confirmar, cancelar, estado). |
| `app/recepcao/pacientes/pendencias/portal-robot-panel.tsx` | Painel e formulário no cartão da etapa 2. |
| `app/recepcao/pacientes/pendencias/draft-pipeline.tsx` | Encaixe do painel na etapa 2 (o botão manual continua). |
| `agente-robo/` | O agente (Python + Playwright) e os passos do portal Conecta. |
| `supabase/migrations/20261111120000_portal_robot_renewals.sql` | Pedido do robô também para guia em renovação (`authorization_id`), `patient_id` para reaproveitar o último pedido do paciente. |
| `app/recepcao/pacientes/pendencias/autorizacao-wizard.tsx` | Painel do robô na linha "Renovação pedida" dos pacotes autorizados. |
| `app/gestor/configuracoes/robo-portal/` | Tela do gestor para cadastrar, desativar e reativar os computadores do robô (gera o token sem passar pelo SQL Editor). |

## Área Autorizações (renovação mensal)

**Recepção → Autorizações** (`app/recepcao/autorizacoes`) lista todos os
pacientes dos planos que o robô atende (`ROBOT_PORTALS` em
`lib/portal-robot-pure.ts`; hoje IASEP → portal Conecta), com uma linha por
terapia e a situação dela (`lib/autorizacoes/board-pure.ts`):

| Aba | Quem aparece |
|---|---|
| Pacientes | Todos os pacientes do plano, de A a Z, com a situação de cada terapia. Abrindo o paciente: renovar pelo robô, adicionar terapia, documentos. |
| Aguardando o plano | Todo paciente com ao menos uma terapia com o robô (fila/enviando) ou enviada ao plano sem resposta, mesmo que outra terapia peça ação ("Também: …"). Quem espera há mais tempo primeiro. |

**Renovar pelo robô** confere sessões e vigência (sugeridas pela guia anterior),
grava a guia nova como "pendente" (`requestAuthorizationRenewal`, que aceita
guia ativa, vencida ou esgotada) e já abre o formulário do robô. O formulário
vem com o **último pedido do paciente** (médico, CID, terapias, carteirinha);
sem pedido anterior, usa o CID do cadastro e as terapias autorizadas. O laudo
sai dos documentos do paciente (ou é enviado do computador e fica na ficha).
Quando o plano responder, **Registrar resposta do plano** na mesma linha.

Contato novo (1ª guia) continua na **Fila de entrada**.

## Médico do paciente e descrição automática

- Cada paciente tem um **médico solicitante** (`patients.portal_robot_professional_id`), definido uma vez no painel do paciente em Autorizações ("Definir médico" / "Trocar"). O formulário do robô usa sempre esse médico, inclusive no primeiro pedido. Paciente sem médico definido herda o médico do primeiro pedido enviado.
- A **descrição** de cada terapia vazia no formulário vem do nome na tabela de preços do plano (`insurer_price_tables`).
- **Salvar sem enviar**: o formulário do robô pode ser guardado como está (`patients.portal_robot_form_draft`, um rascunho por paciente) e volta igual ao abrir de novo; é apagado quando o pedido entra na fila. Migration `20261208130000_patients_robot_form_draft.sql`; sem ela o botão não aparece.
- Exige a migration `20261208120000_patients_robot_professional.sql`. Sem ela, o painel esconde o bloco do médico e o formulário volta a usar o médico do último pedido.

## Vários anexos no mesmo pedido

O formulário do robô aceita o laudo e mais até 4 arquivos ("+ Outro anexo"; "Enviar do computador" aceita vários). Eles vão em `payload.extra_attachments`, e a rota `claim` entrega `extra_urls`. O agente 1.2.0+ anexa todos no passo 5, um depois do outro. Agentes antigos anexam só o laudo.

## Robô que se atualiza e liga sozinho (agente 1.5.0+)

- **Atualização:** sem pedido na fila, o `claim` devolve `latest_version`, que é o `VERSAO` do `agente-robo/agente.py` publicado. Se for mais nova, o agente pede `POST /api/portal-robot/agent-update`, recebe os arquivos de código (`AGENT_FILES`, em `lib/portal-robot-agent-files.ts`), grava por troca atômica na própria pasta e sai com código 3. O `.env`, a `sessao_navegador` e a `.venv` nunca passam por aí. Os arquivos vão no deploy por `outputFileTracingIncludes` (`next.config.ts`). Ou seja: o que entra na `main` dentro de `agente-robo/` chega sozinho ao computador da clínica.
- **Laço:** o `iniciar.sh` (e o `iniciar.bat`) liga de novo depois da atualização (código 3, com `pip install -r requirements.txt`) e depois de queda por erro (espera 30 s). Ctrl+C desliga de vez.
- **Início automático:** `./instalar_inicio_automatico.sh` cria `~/.config/autostart/agente-robo.desktop`, que abre um terminal com o `iniciar.sh` quando a pessoa entra no computador (COSMIC, GNOME ou o terminal padrão). Para desfazer, apague esse arquivo.

## Conferência automática da resposta do plano

Agente 1.1.0+. Quando não há pedido na fila, a cada `CONSULTA_MINUTOS` (padrão 30) o agente:

1. `POST /api/portal-robot/plan-checks` (token Bearer): recebe até 10 pedidos `enviado` da clínica, com nº da guia do prestador, sem resposta final e não conferidos nas últimas 2 h (até 60 dias depois do envio).
2. No portal, **só leitura** (`consultar_guia` em `conecta_portal.py`), pelo caminho que a equipe gravou: Pesquisa de Guias, filtro "Nº Guia Prestador" e o período desde o pedido, Pesquisar, marca a guia e abre "Detalhes". Lê a situação, a senha, a validade, a data da autorização, o nº da guia da operadora e, em cada item, "Qtd. Solic." / "Qtd. Aut." / "Cancelado".
3. `POST /api/portal-robot/plan-check`: o CRM guarda a leitura em `portal_robot_jobs.result.plan_check` (`normalizePlanCheck`). As guias do CRM **não** mudam.

Na área Autorizações, cada terapia daquele pedido passa a "Plano autorizou N de M sessões: conferir", "Plano não autorizou esta terapia: conferir" ou "Plano negou a guia: conferir". O botão "Conferir e registrar" abre a "Resposta do plano" já preenchida: autorizado/negado, nº da guia da operadora, sessões autorizadas da terapia e validade, se for menor. A recepção confere e salva. A gravação continua sendo `registerAuthorizationRenewalResponse`. Autorização parcial é tratada por terapia: item com 0 autorizado vem como negado.

Os seletores da pesquisa vêm da gravação da equipe (`playwright codegen`, 12/2026): o textbox "Nº Guia Prestador", o botão "Pesquisar", a linha da guia com o checkbox e o link "Detalhes". O período da pesquisa só é ampliado quando os campos de data da solicitação estão habilitados. Se não der para ampliar e a guia tiver mais de 9 dias, o agente não marca "não encontrada".

**Guia TISS (agente 1.3.0+):** com a guia autorizada (total ou parcial), o agente clica no botão de baixar/imprimir a guia TISS nos Detalhes e manda o PDF para `POST /api/portal-robot/plan-check-file?job_id=…`. Ela vira documento "Autorização" do paciente, uma vez por pedido (`plan_check.tissDocumentId`), e a nota de "Conferir e registrar" avisa que a guia está salva.

**Teste manual (agente 1.4.1+), sem o CRM:** `python agente.py --consultar <nº guia prestador> [--desde dd/mm/aaaa]` faz a mesma leitura, mostra o resultado e salva a guia TISS em `guias_tiss/`.

**Registro automático (12/2026):** com a resposta final lida, a rota `plan-check` grava sozinha cada guia pendente daquele pedido (`autoRegisterPlanAnswer` / `planRegistration`). Autorizada fica ativa, com o nº da guia da operadora (ou a senha), as sessões lidas e a validade (a menor entre o mês pedido e a do portal). Negada, ou item com 0 sessões, fica negada. Terapia que não aparece na guia, ou autorizada sem número, fica em "Plano respondeu" para registro manual. É feito uma vez por pedido (`result.auto_registered`, com o estado anterior de cada guia). "Desfazer" (`undoAutoRegistration`) devolve as guias a pendente, exceto as que já tiveram sessão usada.

**Aba "Plano respondeu":** reúne os pacientes com resposta lida no portal (`plano_respondeu`) e ainda não registrada, a mais antiga primeiro. Um paciente pode estar nela e em "Aguardando o plano" ao mesmo tempo (`tabsOf`).

**Conferir agora (agente 1.4.0+):** em Aguardando o plano há "Conferir todos no portal", e cada pedido enviado tem "Conferir no portal agora". O botão marca `result.plan_check_requested_at` nas guias (`requestPlanCheckNow`). Sem pedido na fila, a rota `claim` devolve `check_now: true` e o agente confere em até 1 minuto, com essas guias primeiro e sem esperar o intervalo. A leitura, ou `{ skipped: true }` quando não dá para ler, limpa a marca. A tela se atualiza sozinha por 4 minutos.

Situação ainda em análise: a linha continua em "Aguardando o plano" e o robô consulta de novo depois. Guia não encontrada na pesquisa: a linha mostra "o robô não achou no portal".

## Regras de segurança do fluxo

- **Nada é enviado sem confirmação humana** no modo "Enviar ao plano". O modo
  "Só simular" preenche tudo e para no resumo, sem enviar.
- **Um pedido em aberto por contato** (índice único). Contato com guia já
  enviada/autorizada/dispensada não aceita pedido novo (AGENTS.md §3).
- **Depois de confirmado, nunca repete sozinho.** Se o robô clicou em Autorizar
  e não leu a resposta, o pedido fica em **"Conferir no portal"**. Se o agente
  parar depois da confirmação, a próxima reserva marca o pedido assim também.
- **Cancelar** só antes da confirmação.
- O agente só enxerga pedidos da clínica dele. O token fica só no agente; o
  banco guarda o SHA-256.
- CID no padrão CID-10 (o portal não aceita CID-11, como 6A02).

## Instalação

### 1. Banco
Aplicar a migration `20261106120000_portal_robot.sql` (Supabase CLI ou SQL Editor).
Atualizar `lib/database.types.ts` quando for conveniente (o código usa cast
para as tabelas novas, como já é feito em `lib/reception-queue.ts`).

### 2. Token do agente
No CRM, como gestor: **Configurações → Robô do portal → Cadastrar robô**. O
sistema gera o token, guarda só o SHA-256 e mostra a linha `AGENT_TOKEN=...`
uma única vez, para colar no `.env` do agente. Na mesma tela dá para
**desativar** (corta o acesso na hora) e reativar cada computador, e ver se ele
está ligado.

Alternativa pelo terminal, no computador do agente:

```bash
python3 gerar_token.py "Computador da recepção"
```

e rodar o `insert` mostrado no SQL Editor do Supabase.

### 3. Agente
Na pasta `agente-robo/`: copiar `env.exemplo` para `.env`, preencher
`CRM_URL`, `AGENT_TOKEN`, login do portal e dados do atendente. Rodar
`iniciar.bat` (Windows) ou `./iniciar.sh` (Linux). Na primeira vez ele instala
o Playwright e o Chromium. A janela fica aberta enquanto a clínica usa o robô;
a tela do CRM mostra "Robô do portal ligado/desligado".

### 4. Primeiro uso
Num contato real, usar **"Só simular"** e conferir o resumo no portal (o
navegador do agente fica visível com `HEADLESS=0`). Com a simulação certa,
usar "Enviar ao plano".

## Próximos passos possíveis

- Conferência automática da resposta do plano: ver a seção acima.
- Outros portais (Unimed, GEAP…) como novos módulos do agente, escolhidos por
  `portal_robot_jobs.portal`, e uma linha em `ROBOT_PORTALS` para a área Autorizações.
