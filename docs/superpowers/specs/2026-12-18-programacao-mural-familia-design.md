# Programação de publicações no Mural da Família (design)

Status: **proposta, aguardando aprovação do dono do projeto.** Nada foi implementado.

## 1. Intenção

Tornar o mural uma via ativa para os responsáveis que já fizeram login: dar um motivo semanal para voltar, converter quem usa pouco, educar os pais sobre o que fazer pelo portal e posicionar o mural como o contato oficial mais rápido com a clínica.

Etapas dos 5As cobertas: Atração (semanas 1 a 3), Arguição e Ação (semanas 4 a 8), Apologia (semanas 9 a 12). Lente principal: Marketing 4.0 (jornada e conteúdo). Lente 5.0 na medição e na segmentação por quem já fez login.

### Metas e não metas

- Meta: uma publicação por semana, cadastrada de uma vez e publicada sozinha para todos os responsáveis elegíveis.
- Meta: o gestor vê, em uma tela, o que vai ao ar, o que já foi e para quantas famílias.
- Não meta: feed coletivo entre famílias, comentários, curtidas ou edição de post já publicado.
- Não meta: aviso por WhatsApp ou e-mail (decisão do dono: fica fora desta versão).
- Anti-meta: virar spam. Se uma família receber o mesmo recado duas vezes, ou recado sem sentido para ela, o canal perde a confiança que queremos construir.

## 2. Limites do sistema hoje (verificados no código)

- `feed_posts` é privado por criança. Não existe post coletivo.
- Publicar no mural não gera notificação. O ganho de reativação depende de a família abrir o portal sozinha. Esse é o maior risco de resultado, e o calendário foi escrito para que cada post traga um motivo próprio para abrir (ação concreta, não só informação).
- `feed_posts.author_id` é obrigatório e a RLS exige `author_id = auth.uid()` na inserção. A publicação automática, feita pelo banco, não passa por essa política e precisa de `security definer`.
- Já existe o padrão de jobs no banco: `pg_cron` chamando funções SQL (`20260920000000_conversation_attendances.sql`, `20260913250000_google_calendar_sync_reconcile_cron.sql`). A publicação reaproveita esse padrão, sem rota HTTP e sem segredo novo.

## 3. Abordagens consideradas

| | Descrição | Troca |
|---|---|---|
| **A (escolhida)** | Biblioteca de publicações com data. Um job diário no banco cria uma cópia por responsável elegível | Uma tabela de campanhas, uma de entregas e uma tela pequena. Nenhum risco para a RLS do mural |
| B | Botão "publicar para todos" sem agendamento | Mais simples, mas depende de alguém lembrar toda semana |
| C | Um post compartilhado por todos | Muda o modelo privado por criança e a RLS. Risco alto, ganho nenhum agora |

## 4. Desenho do cadastro (abordagem A)

### 4.1 Dados

```sql
create table family_broadcasts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  title text not null,                 -- nome interno, só o gestor vê
  body text not null,                  -- texto que a família lê; aceita {{responsavel}}
  scheduled_for timestamptz not null,  -- quando entra no ar
  status text not null default 'agendada'
    check (status in ('agendada','publicada','pausada')),
  created_by uuid not null references profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table family_broadcast_deliveries (
  broadcast_id uuid not null references family_broadcasts(id),
  guardian_id uuid not null references guardians(id),
  feed_post_id uuid not null references feed_posts(id),
  created_at timestamptz not null default now(),
  primary key (broadcast_id, guardian_id)   -- idempotência: o job pode rodar duas vezes sem duplicar
);
create index on family_broadcasts (status, scheduled_for);
```

### 4.2 Quem recebe (elegibilidade)

Responsável (`guardians`) que:
- tem `portal_enabled = true` e `profile_id` preenchido;
- aceitou o termo (`lgpd_consent_at is not null`). O portal bloqueia tudo até o aceite, então ele é o marcador confiável de "já fez login";
- pertence a paciente ativo da mesma `clinic_id` da campanha.

Deduplicação: um responsável com mais de um filho recebe **uma** cópia, na criança com vínculo mais antigo. Dois responsáveis da mesma criança recebem a mesma publicação em uma única linha de `feed_posts` (o mural é por criança, os dois a veem).

Os posts são só de texto. Assim a trava de consentimento de imagem (`feed_media`) nunca é acionada.

### 4.3 Publicação

- Função `publish_due_family_broadcasts()` (`security definer`, `search_path` fixo), agendada no `pg_cron` todo dia útil às 10h (horário de Brasília).
- Em uma passada, para cada campanha `agendada` com `scheduled_for <= now()`: monta o texto por responsável (`{{responsavel}}` vira o primeiro nome), insere em `feed_posts` e em `family_broadcast_deliveries`, e marca a campanha `publicada` com `published_at`. Operação em lote, sem consulta por família (sem N+1).
- Autor do post: o gestor que cadastrou a campanha (`created_by`), por exigência da coluna `author_id`. A família vê o nome do autor; por isso o cadastro pede que quem cadastra seja alguém reconhecível, ou a decisão 1 da seção 7 muda isso.
- Falha no meio não deixa metade publicada: a função roda em uma transação por campanha e a chave primária de entregas impede cópia dupla na nova tentativa.

### 4.4 Segurança

- RLS: `family_broadcasts` e `family_broadcast_deliveries` leem e escrevem só `gestor` da própria clínica. Família e demais papéis não enxergam a biblioteca.
- A função grava em `feed_posts` ignorando a política de inserção, por ser `security definer`. Ela só lê a elegibilidade descrita em 4.2 e filtra por `clinic_id`.
- Teste de banco novo em `supabase/tests/` seguindo `022_family_feed_test.sql`: quem recebe, quem não recebe, dedup por responsável, idempotência na segunda rodada e isolamento entre clínicas.

### 4.5 Tela do gestor (Experiência do Operador)

Rota `app/gestor/mural`, Server Component com `loading`.

- **Ação primária:** "Nova publicação" (texto, data e hora). Pré-preenchida com a próxima terça às 10h e o nome do responsável como variável.
- A tela já abre mostrando o trabalho: próximas publicações em ordem de data, com "Pausar" e "Publicar agora" no próprio item; abaixo, as já publicadas com "Entregue a 118 famílias".
- Sem edição de campanha já publicada (o mural não permite editar post). Campanha futura é editável no próprio item.
- Erro com próxima ação, por exemplo: "Nenhuma família elegível ainda. Abra o portal e aceite o termo de uso para começar."
- Cliques para a tarefa principal: 2 a partir da home do gestor (abrir Mural, Nova publicação).
- Medição de latência: a publicação roda fora da tela, no job. A tela lê no máximo algumas dezenas de linhas, com índice em `(status, scheduled_for)`. Será medida na implementação.
- Nenhum KPI nesta versão. Quando entrar indicador de efeito (por exemplo, famílias que abriram o portal na semana do post), ele nasce com "vs. semana anterior", conforme a regra 1 do projeto.

### 4.6 Carga inicial

Uma migration insere as 12 publicações abaixo como `agendada`, a partir de terça, 12/01/2027, às 10h. Migration não é aplicada no Supabase de produção sem pedido explícito (regra 4 do projeto).

## 5. Calendário: 12 publicações (uma por semana, terça, 10h)

Convenções: "Mensagem" é o texto exato que a família lê; `{{responsavel}}` vira o primeiro nome. Textos curtos, em português simples, dirigidos ao responsável. Nenhum cita aniversário, preço, telefone ou promessa de resultado. A coluna "Medir" é o sinal que mostra se a publicação funcionou.

### Fase 1: Atração (dar o primeiro motivo para voltar)

**1. 12/01: Boas-vindas, "este é o seu mural"** (Assimilação)
> Oi, {{responsavel}}! Este é o mural da família. Aqui a equipe deixa recados e novidades sobre o atendimento. Toda terça você encontra algo novo por aqui. Dê uma olhada no menu: dá para falar com a gente, avisar uma falta e ver seus documentos.

Ação: abrir o portal e passar pelo menu. Medir: acessos ao portal na semana, contra a semana anterior.

**2. 19/01: Foto da criança no mural da recepção** (Atração)
> {{responsavel}}, que tal colocar a fotinho do seu filho ou da sua filha no nosso mural da recepção? Leva menos de um minuto: é só tocar em "Enviar foto agora" na primeira tela. Escolha uma foto com o rosto bem visível e boa luz.

Ação: enviar foto. Medir: fotos enviadas na semana. Observação: a foto vai para a recepção e a família controla o uso de imagem em "Privacidade".

**3. 26/01: Avise uma falta em segundos** (Atração)
> Precisou faltar? Avise aqui, sem ligar nem escrever em vários lugares. Toque em "Avisar ausência", escolha o dia e pronto: a equipe já vê o aviso e cuida do resto. Quanto antes você avisa, mais fácil fica para todo mundo.

Ação: usar "Avisar ausência". Medir: ausências avisadas pelo portal, contra a semana anterior.

### Fase 2: Arguição e Ação (educar e criar o hábito)

**4. 02/02: Quer trocar o horário?** (Arguição)
> Se o horário não está funcionando, você pode pedir a troca aqui mesmo, no portal. Toque em "Pedir outro horário", diga o que precisa e a recepção responde com as opções disponíveis. Sem fila no telefone.

Ação: usar "Pedir outro horário". Medir: pedidos de troca pelo portal.

**5. 09/02: Por que o mural é o nosso canal oficial** (Ação)
> {{responsavel}}, uma dica importante: pelo portal a sua mensagem fica ligada ao cadastro do seu filho ou da sua filha e chega direto a quem precisa saber. Assim nada se perde em conversa antiga e você não repete a história toda. Por isso este é o nosso caminho oficial e mais rápido. Escreva para a equipe pelo campo de mensagem aqui no portal.

Ação: mandar a primeira mensagem pelo chat. Medir: mensagens de responsáveis pelo chat do portal, contra a semana anterior.
Pendência: não prometer prazo de resposta. A recepção informa um prazo real antes de publicar (decisão 2 da seção 7).

**6. 16/02: Envie o documento sem sair de casa** (Ação)
> Precisa mandar uma guia, um laudo ou outro documento? Anexe direto no portal, em "Enviar documento". Fica guardado no cadastro certo, sem precisar mandar foto por WhatsApp e esperar alguém salvar.

Ação: anexar documento. Medir: documentos enviados pelo portal.

**7. 23/02: Como ajudar no dia do atendimento** (Arguição, conteúdo educativo)
> Algumas coisas simples ajudam o atendimento: chegar uns minutos antes, deixar a criança descansada e avisar a equipe se algo mudou em casa ou na escola. Aconteceu algo importante esta semana? Conte para a equipe pelo portal antes da sessão.

Ação: mandar uma informação à equipe. Medir: mensagens enviadas antes das sessões. Revisão: texto educativo e sem orientação clínica, mas deve passar pelo responsável técnico antes do envio.

**8. 02/03: Privacidade e fotos, você escolhe** (Arguição, confiança)
> Sua família decide como as imagens do seu filho ou da sua filha são usadas. Em "Privacidade" você liga ou desliga o uso de imagem quando quiser, e a equipe respeita a sua escolha. Passe lá e confira se está do jeito que você prefere.

Ação: abrir a seção Privacidade. Medir: aberturas da seção e alterações. Observação: reduz o medo de enviar foto (publicação 2) e reforça a LGPD.

### Fase 3: Apologia (fortalecer o vínculo e pedir recomendação)

**9. 09/03: Quem cuida de você na recepção** (Atração, humanização)
> Por trás de cada aviso aqui no portal tem gente de verdade. A equipe da recepção organiza horários, documentos e recados para que o seu dia seja mais leve. Tem uma dúvida ou uma sugestão? Escreva para a gente por aqui, a mensagem chega direto.

Ação: mandar uma mensagem. Medir: mensagens com sugestão ou dúvida. Observação: acrescentar foto da equipe no ato do cadastro só com autorização escrita de cada pessoa.

**10. 16/03: Seu Wi-Fi na recepção** (Ação, condicional)
> Esperar também precisa ser confortável. Se você ainda não pegou, o cupom do Wi-Fi está na primeira tela do portal, em "Seu cupom do Wi-Fi". Toque em "Pegar meu cupom" e use na recepção.

Condição: só entra se o cartão do cupom estiver configurado no portal (`lib/wifi-coupon.ts`). Se não estiver, trocar por uma publicação de dica de uso do portal. Medir: cupons emitidos na semana.

**11. 23/03: Conta pra gente como foi** (Apologia)
> {{responsavel}}, a sua opinião vale muito para nós. Tem um minutinho para contar como está sendo a experiência da sua família? É só tocar em "Avaliar" no portal. A equipe lê cada resposta.

Ação: responder a pesquisa. Medir: respostas à pesquisa de satisfação, contra o mês anterior.

**12. 30/03: Conhece uma família que precisa disso?** (Apologia)
> Se você conhece uma família que está procurando apoio para o desenvolvimento do filho, pode indicar o FaçaAmigos. O primeiro passo é o mapeamento gratuito, feito com muito cuidado e acolhimento. Quem quiser conversar com a gente é só pedir pelo nosso contato oficial.

Ação: indicar a clínica. Medir: novos contatos com origem "indicação". Travas: usa "mapeamento", sem promessa de resultado e sem telefone no texto. O canal de contato da clínica aparece pelo próprio atendimento, nunca misturado ao do Playground.

### Travas conferidas

- Sem serviço de aniversário, sem preço, sem Playground ou Circuito nos textos (só a clínica).
- "Mapeamento", nunca "avaliação" ou "teste", para o produto gratuito. A publicação 11 fala de **pesquisa de satisfação**, que é outra coisa; o botão do portal é "Avaliar" por ser o rótulo existente na tela.
- Sem promessa de resultado, cura ou prazo de melhora; sem depoimento nem "antes e depois".
- Texto dirigido ao responsável, sem apelo de consumo à criança.
- Famílias típicas e atípicas com o mesmo peso: nenhum texto presume diagnóstico.
- Nenhum telefone ou e-mail no texto.

## 6. O que fica para quem constrói

- Tabelas, RLS, função `publish_due_family_broadcasts`, agendamento no `pg_cron`, tela `app/gestor/mural`, teste de banco e testes unitários da substituição de variáveis.
- Ordem sugerida: migration e teste de banco, função de publicação, tela do gestor, carga das 12 publicações.

## 7. Decisões que dependem do dono

1. **Autor visível.** Como o mural mostra o autor, os posts sairiam com o nome do gestor que cadastrou. Preferir um nome fixo ("Equipe FaçaAmigos") exige criar um perfil dedicado de sistema. Sugestão: perfil dedicado, porque a família reconhece a equipe e não uma pessoa.
2. **Prazo de resposta** a citar na publicação 5. Sem número real da recepção, o texto fica como está, sem prazo.
3. **Cupom do Wi-Fi** (publicação 10): está ativo no portal em produção?

## 8. Revisão após aprovação (2026-12-18)

O dono aprovou o design e decidiu: **perfil dedicado** como autor, **cupom do Wi-Fi ativo** (publicação 10 mantida) e **e-mail de aviso** para os responsáveis que já fizeram login. Ajustes que isso provoca:

1. **Aviso por e-mail.** Cada entrega gera um e-mail (Brevo, `lib/email.ts`) com assunto "Tem novidade no mural da família" e um botão para o portal. O e-mail **não repete o texto** da publicação: só leva a família ao portal (privacidade e motivo para abrir). Só recebe quem tem `guardians.email`. A publicação sai pelo `pg_cron` chamando uma rota Next.js, porque o envio de e-mail só existe no app.
2. **Chave de entrega por responsável com login.** `family_broadcast_deliveries` passa a ter chave `(broadcast_id, profile_id)`, não `guardian_id`: um responsável com dois filhos tem duas linhas em `guardians` com o mesmo `profile_id` e deve receber um e-mail só.
3. **Um post por criança, sem nome próprio.** Dois responsáveis da mesma criança leem o mesmo `feed_post`, então o texto do mural não pode levar o nome de um deles. `{{responsavel}}` vira "família" no post (ex.: "Oi, família!"). O e-mail pode usar o primeiro nome.
4. **Autor.** Perfil dedicado "Equipe FaçaAmigos" por clínica (usuário de autenticação sem login, perfil inativo, referência em `clinics.family_broadcast_author_id`).
5. **Carga inicial** passa de migration para o botão "Carregar calendário sugerido" na tela do gestor (1 clique, só aparece com a biblioteca vazia), porque a carga precisa do `clinic_id` e do autor de cada clínica.
6. **Sem opção de parar de receber e-mail nesta versão.** Risco aceito até decisão do dono (ver plano, seção Review Focus).

## 9. Enquete de um toque (2026-12-18)

Objetivo: engajar e criar comunidade (decisão do dono). Mantidos os 12 recados semanais; as enquetes são **adicionais**, às quintas das semanas 3, 7 e 11, para no máximo duas publicações por semana. Resposta em um toque no próprio post; o gestor vê placar simples por opção e participação com comparativo com a enquete anterior (regra 1 do projeto), sem saber quem votou em quê.

- Dados: `family_broadcasts.poll_options`, `feed_posts.broadcast_id` e `feed_posts.poll_options` (cópia), `family_poll_votes` (chave `(broadcast_id, profile_id)`; o responsável lê só o próprio voto), funções `vote_family_poll` e `family_poll_results`.
- Regras: só vota quem recebeu a enquete; opção precisa existir; aberta por 14 dias após a publicação; votar de novo troca o voto.
- Temas sugeridos (o gestor pode trocar antes de irem ao ar): horário da roda de conversa; tema de oficina para famílias; encontro de famílias.
