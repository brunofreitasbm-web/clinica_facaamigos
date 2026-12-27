# Destaques da equipe, badges e trilha de 2 anos

**Para quê:** reconhecer, todo mês e sem pagamento, quem mais se destaca nas métricas que o gestor ligar, e motivar cada operador com conquistas próprias.

## Decisões do gestor
- Divulgação por aviso na tela inicial, menu "Destaques" e circular em PDF.
- A equipe vê só os destaques; cada pessoa vê a própria nota e os próprios badges.
- Todas as funções participam desde janeiro de 2027.
- Ligar/desligar, métricas, pesos, metas, prazos, mínimos, participantes e critérios dos badges são dados editados em Gestão > Equipe > Destaques. No código só há nomes, textos e a conta. O programa nasce desligado.
- Recepção e Supervisão são grupos separados. Recepção: resposta à família, confirmação até a véspera, renovação de guia, documentos antes da 1ª sessão e motivo de falta. Supervisão: PTS e pré-cadastro.
- Dois logins da mesma pessoa podem ser somados.
- Os badges vão virar botons: arte vetorial de 38 mm em `public/brand/badges`.

## Regras
- Nota de 0 a 100: cada métrica rende `% cumprido / meta` (máximo 100), ponderada pelo peso. Métrica sem tarefa no mês sai da conta.
- Disputa por função. Concorre quem fez o mínimo de tarefas; vence a maior nota que alcance a nota mínima; empate elege todos. Quem está só na função aparece como "meta atingida" se cumprir todas as metas.
- Badge de métrica: meses com a meta batida e o mínimo de tarefas. "Destaque do Mês": meses entre os destaques. "Constância": meses seguidos.
- Trilha: 8 marcos por meses bons (nota mínima alcançada, mesmo com poucas tarefas), sugeridos em 1, 3, 6, 9, 12, 15, 18 e 21. Conta desde a entrada de cada um e não regride.
- Badge conquistado não se perde se o critério mudar. Retirar a publicação de um mês desfaz só o que foi ganho nele.

## Abordagens
1. **Apuração própria por pessoa, com retrato mensal publicado (escolhida):** mede o que é de cada um e o mês publicado não muda depois.
2. Reaproveitar o motor de PLR: descartada, porque quase todas as métricas dele são da clínica inteira.
3. Placar ao vivo: descartada, porque expõe a posição de todos e estimula volume em vez de qualidade.

## Onde está
- Banco: `supabase/migrations/20261227190000_destaques_da_equipe.sql` (aplicar é ação separada).
- Regras: `lib/destaques/pure.ts`. Leitura: `lib/destaques/dados.ts`. Telas: `app/gestor/destaques`, `components/destaques`.

## Limites conhecidos
- Mês sem nenhuma tarefa não anda na trilha.
- No faturamento, e na recepção em tudo menos a resposta à família, o sistema não registra quem fez. Vale o número da área toda, e só para quem entrou no sistema do mês em diante. Com duas pessoas na recepção, só a resposta as diferencia.
- Resposta dada por supervisora não conta para a nota dela.
- Renovação mede o pedido feito com antecedência, não a aprovação do convênio.
