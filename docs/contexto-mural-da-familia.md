# Contexto: fluxo do Mural da Família

Documento autocontido para reimplementar o fluxo em outro sistema. Origem: sistema de uma clínica de terapia infantil (Next.js App Router + Supabase: Postgres com RLS e Storage).

## 1. Visão geral

O nome "Mural" cobre três coisas distintas:

| Fluxo | Quem envia | Quem vê | Para quê |
|---|---|---|---|
| A. Recados do mural (feed) | Equipe | Equipe e responsável | Recados e fotos sobre a criança, privados por paciente |
| B. Foto da criança ("Mural da Família") | Responsável | Responsável e equipe | Mural físico da recepção e reconhecimento da criança |
| C. Cupom "mural" (Wi-Fi) | Sistema, a pedido do responsável | Responsável | Benefício usado em outro sistema (PDV) |
| D. Publicações programadas | Gestor (biblioteca com data); o sistema publica | Responsável de cada criança | Manter o canal ativo: login, conversão, educação e contato oficial |

O mural **não** é uma rede social: não há feed coletivo entre famílias, comentários, curtidas, edição, exclusão nem notificação ao publicar.

## 2. Atores e permissões

- **Equipe administrativa** (`gestor`, `supervisor`, `recepcao`): lê e publica no mural de qualquer paciente da própria clínica.
- **Terapeuta**: lê e publica somente para pacientes vinculados a ele.
- **Responsável**: somente leitura no feed, restrito aos filhos vinculados. Envia a foto da criança, controla o consentimento de imagem e pega cupom.

Isolamento obrigatório: por clínica (multi-tenant) e por vínculo com o paciente, aplicado no banco (RLS), não só na interface.

## 3. Modelo de dados

```sql
create table feed_posts (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id),
  author_id uuid not null references profiles(id),
  body text,                       -- opcional se houver foto
  created_at timestamptz not null default now()
);

create table feed_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references feed_posts(id),
  storage_path text not null,      -- caminho no bucket, nunca URL pronta
  mime_type text not null,
  created_at timestamptz not null default now()
);

-- foto da criança
alter table patients add column photo_storage_path text;
alter table patients add column photo_updated_at timestamptz;

-- consentimentos, por responsável
alter table guardians add column lgpd_consent_at timestamptz;
alter table guardians add column image_consent boolean not null default true;
alter table guardians add column image_consent_updated_at timestamptz;
```

Dependências assumidas: `patients(id, clinic_id, full_name)`, `profiles(id, full_name, role, active)`, `guardians(id, patient_id, profile_id, full_name, phone, email)` e um vínculo usuário↔paciente com papel (`has_patient_access(patient_id, papeis[])`).

### Armazenamento

| Bucket (privado) | Caminho | Limite do bucket |
|---|---|---|
| `family-feed-media` | `{patientId}/{postId}/{mediaId}-{nomeSanitizado}` | 25 MB |
| `patient-photos` | `{patientId}/photo` (fixo, sobrescreve) | 10 MB |

Nenhum bucket tem acesso direto do cliente. O servidor, com credencial de serviço, grava os arquivos e gera URLs assinadas com validade de 900 s, só depois de a autorização ter sido conferida.

### Regras de acesso (RLS)

- `feed_posts` leitura: paciente da clínica do usuário E (papel administrativo OU vínculo `terapeuta`/`responsavel`).
- `feed_posts` inserção: `author_id` = usuário logado E paciente da clínica E (papel administrativo OU vínculo `terapeuta`).
- `feed_media` leitura: mesma regra do post.
- `feed_media` inserção: somente o autor do post.
- Não há políticas de update ou delete.

## 4. Fluxo A: publicar e ler recados

### A1. Publicação manual (ficha do paciente)

1. Formulário com texto livre e fotos múltiplas, visível para os quatro papéis de equipe. Botão: "Publicar no mural".
2. No navegador, cada foto é comprimida (maior lado 1600 px, qualidade 0,82, sem ampliar).
3. Servidor valida: usuário é equipe ativa; há texto ou foto; no máximo 6 fotos; cada uma até 25 MB.
4. Insere `feed_posts` com a sessão do usuário (a RLS decide a permissão).
5. Para cada foto, em sequência:
   - detecta o tipo real pelos bytes (JPEG, PNG, WEBP e demais imagens permitidas); não confia no tipo informado pelo cliente;
   - insere `feed_media` (a trava de consentimento atua aqui);
   - envia o arquivo ao bucket; se falhar, apaga a linha de `feed_media`.
6. Falha em foto não derruba o post. Retorno: `{ success: true, failedUploads: n }` e aviso "Publicado, mas n foto(s) não puderam ser enviadas."

### A2. Publicação pelo relatório devolutivo

Estados de `draft_reports.status`: `gerado` → `em_revisao` → `aprovado` → `enviado`.

1. A IA gera um rascunho para um período; nada vai para a família.
2. O terapeuta edita (`em_revisao`).
3. Terapeuta ou supervisão aprovam manualmente (texto final obrigatório; grava `approved_by` e `approved_at`).
4. "Enviar ao mural da família": só se `aprovado` e com texto. Cria um `feed_posts` com `body` = texto final (sem mídia) e marca o relatório como `enviado`. As duas escritas não são transacionais.

### A3. Leitura

- Consulta por paciente, mais recente primeiro, com autor (padrão "Equipe" se não resolver) e mídias.
- URLs assinadas geradas na hora. Mídia que falhar na assinatura é omitida.
- Formato entregue à tela: `{ id, body, createdAt, authorName, media: [{ id, url, mimeType }] }`.
- Cartão: autor, data, texto, miniaturas 96×96 (outros tipos viram link "Abrir anexo").
- Estado vazio para a família: "Nenhum recado no mural. As novidades e momentos de {nome} registrados pela equipe clínica aparecerão aqui."
- Responsável com mais de um filho alterna pelo parâmetro `?patient=`, aceito só se o id estiver na lista já filtrada pelo banco.

## 5. Fluxo B: foto da criança

1. No portal, cartão de destaque: "Coloque a fotinho de {nome} no nosso mural!" com botão "Enviar foto agora". Se já houver foto: "Foto no mural ✓" e "Trocar foto".
2. Diálogo com orientação (rosto visível, boa luz), seletor de imagem e prévia.
3. Navegador comprime (maior lado 512 px, qualidade 0,82).
4. Servidor valida, nesta ordem:
   - usuário é responsável;
   - arquivo presente, até 8 MB;
   - tipo real pelos bytes: JPG, PNG ou WEBP (GIF recusado);
   - **vínculo do responsável com a criança, antes do upload** (o upload usa credencial de serviço e sobrescreve; sem essa checagem qualquer login trocaria a foto de qualquer paciente).
5. Envia para `patient-photos/{patientId}/photo` com sobrescrita.
6. Chama a função `set_patient_photo(patient_id, path)` (`security definer`), que revalida o vínculo e altera só `photo_storage_path` e `photo_updated_at`. Não há UPDATE direto em `patients` pelo responsável.
7. Confirmação "Foto enviada!".

Consumo: a foto aparece no portal e na tela "Cadastro e gestão" do paciente. Não existe tela de exportação, impressão ou moderação para o mural físico; essa etapa é manual.

## 6. Consentimento (LGPD e imagem)

- O portal bloqueia a interação até o responsável aceitar o termo (`accept_family_lgpd_consent()`).
- O consentimento de imagem vem ligado por padrão; o responsável liga ou desliga na seção "Privacidade" (`set_family_image_consent(bool)`).
- Trigger `before insert on feed_media`: se **qualquer** responsável do paciente revogou, o banco recusa a mídia. Posts só de texto continuam permitidos.
- A revogação não apaga nem oculta fotos já publicadas.
- A trava não se aplica à foto enviada pelo próprio responsável (fluxo B).

## 7. Fluxo C: cupom "mural"

- Cartão "Seu cupom do Wi-Fi", exige termo LGPD aceito e e-mail do responsável.
- O portal chama a função SQL `fa_wifi_mural_coupon` (no projeto do PDV, via RPC) com `{ guardian_id, guardian_name, guardian_phone, guardian_email, kind, peek }`. `peek: true` só consulta; o botão "Pegar meu cupom" emite.
- Resposta: `{ ok, status, kind, code, expires_at, next_coupon_at }`, com `status` em `none`, `issued`, `redeemed` ou `expired`.
- Tipos: `mural` (código `ESPERA-XXXX`, um a cada 30 dias por responsável, validade de 15 dias, um benefício) e `boas_vindas` (`BEMVINDO-XXXX`, um por responsável, após a 1ª avaliação, de segunda a quinta, uso único).
- Um cupom ativo por responsável; as regras ficam na função externa. Sem configuração, o portal funciona sem o cartão.
- Não depende dos fluxos A e B.

## 7.1 Fluxo D: publicações programadas

Desenho: `docs/superpowers/specs/2026-12-18-programacao-mural-familia-design.md`. Plano: `docs/superpowers/plans/2026-12-18-programacao-mural-familia.md`.

- **Biblioteca** (`family_broadcasts`): o gestor cadastra texto e data em `/gestor/mural` (menu Pacientes, "Mural da família"). Com a biblioteca vazia, "Carregar calendário sugerido" cria 12 publicações semanais (terças, 10h de Belém) a partir de `lib/mural-calendar.ts`. Cada item tem "Pausar" e "Publicar agora". Só o gestor lê e escreve (RLS).
- **Quem recebe:** responsável com `portal_enabled`, `profile_id` e termo LGPD aceito (`lgpd_consent_at`, marcador de "já fez login"), de paciente `ativo` com vínculo `responsavel` não revogado. Quem tem dois filhos recebe uma vez, na criança de vínculo mais antigo; dois responsáveis da mesma criança leem o mesmo post.
- **Publicação:** `publish_due_family_broadcasts()` cria um `feed_posts` por criança (só texto; `{{responsavel}}` vira "família") e uma linha em `family_broadcast_deliveries` por responsável. Autor: perfil dedicado "Equipe FaçaAmigos" (`clinics.family_broadcast_author_id`, criado na primeira publicação por `lib/mural-author.ts`). Repetir a chamada não duplica nada.
- **Aviso por e-mail:** `lib/mural-broadcast-run.ts` envia, pelo Brevo, "Tem novidade no mural da família" com o botão "Abrir o mural" (sem repetir o texto). Falha de envio é tentada de novo na rodada seguinte, até 5 vezes; responsável sem e-mail é dispensado. Não há opção de cancelar o aviso nesta versão.
- **Enquete de um toque:** a campanha pode ter `poll_options` (2 a 4 opções; o texto é a pergunta). O post leva `broadcast_id` e uma cópia das opções (a família lê `feed_posts`, não `family_broadcasts`). O responsável vota pelo botão no próprio post (`vote_family_poll`, `app/familia/family-poll.tsx`): um voto por responsável com login, troca de voto permitida e prazo de 14 dias. O gestor vê só o placar agregado (`family_poll_results`) com participação e comparativo "vs. enquete anterior"; ninguém lê quem votou em quê. O calendário sugerido traz 3 enquetes (semanas 3, 7 e 11, às quintas), além dos 12 recados.
- **Agendamento:** `pg_cron` (migration `20261222190000`) chama `POST /api/mural-familia/publicar` em dias úteis às 13h UTC (10h de Belém), com `x-cron-secret`. A URL é literal e o segredo vem do Vault (`cron_secret`); `app.settings.*` não existe no Supabase. Requer `BREVO_API_KEY` no app.

## 8. Limitações do sistema atual (decidir antes de copiar)

1. Sem editar ou excluir publicação, nem remover mídia pela interface.
2. Publicar à mão não avisa a família. As publicações programadas (fluxo D) avisam por e-mail.
3. Se o consentimento estiver revogado, o post com fotos é criado sem elas (pode ficar vazio) e o aviso não explica o motivo.
4. Se o arquivo falhar e a publicação não tiver texto, sobra um post vazio.
5. Relatório devolutivo pode ser publicado e continuar como `aprovado` se a segunda escrita falhar, permitindo envio duplicado.
6. Sem paginação na leitura do mural.
7. Avisos de troca de horário **não** vão para o mural: são mensagens do chat do portal (tabela `messages`).

## 9. Arquivos de referência no sistema de origem

- `supabase/migrations/20260904000022_family_feed.sql`
- `supabase/migrations/20260906000022_family_lgpd_consent.sql`
- `supabase/migrations/20260913260000_patient_photo_wall.sql`
- `lib/feed-posts.ts`, `lib/wifi-coupon.ts`
- `app/recepcao/pacientes/[id]/feed-actions.ts`, `feed-post-form.tsx`, `page.tsx`
- `app/familia/page.tsx`, `actions.ts`, `patient-photo-upload.tsx`, `image-consent-toggle.tsx`
- `app/terapeuta/paciente/[patientId]/relatorio/actions.ts`
