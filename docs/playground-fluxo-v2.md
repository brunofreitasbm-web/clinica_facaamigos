# PlayGround: contexto do fluxo completo (base para a v2)

Documento de contexto do que existe hoje (v1), levantado no código em 30/11/2026. Serve para quem for construir a v2, pessoa ou IA, sem precisar ler o repositório.

## 1. O que é

Avaliação em Ambiente Naturalístico, 2ª etapa do Método FaçaAmigos: a criança brinca no playground e a equipe preenche o **VB-MAPP** em **até 5 visitas**, em vez de uma sala de avaliação.

- É **independente da 1ª avaliação da clínica** (anamnese): não usa a agenda de consultas (`appointments`), não depende da fase do paciente e não altera os dados do acolhimento.
- Locais: **Parque Shopping** (próximo às Lojas Americanas) e **Bosque Grão-Pará** (de frente para a Loja Renner). O Circuito não participa.
- São dois sistemas: a **clínica** (fonte da verdade) e o **PDV** do playground (tablet/caixa), ligados por uma ponte assinada.

## 2. Papéis

| Quem | Onde | Faz o quê |
|---|---|---|
| Supervisão (supervisor ou gestor) | Sistema da clínica, `Supervisão > Playground` | Marca, libera, remarca, cancela, confirma com a família, acompanha pendências |
| Caixa do playground | PDV | Marca chegada e saída da criança |
| Terapeutas do playground (sem login na clínica) | Tablet do PDV | Pontuam itens, registram evolução (texto ou áudio), concluem |
| Terapeuta da clínica | Prontuário do paciente | Lê a ficha preenchida |
| Família | Portal da Família e WhatsApp | Escolhe turno, vê a próxima visita, recebe confirmação |

## 3. Fluxo ponta a ponta

1. **Convite.** Depois da anamnese **realizada**, o Portal da Família mostra o card "Método FaçaAmigos". Sem visita marcada, o botão "Escolher turno no WhatsApp" abre a mensagem pronta: *"Olá, Isabella! Sobre a avaliação em ambiente naturalístico de [criança]: o melhor turno para nós é ___ (segunda ou quarta, manhã ou tarde)."*
2. **Agendamento.** A Supervisão cria a avaliação: criança, local, nível do VB-MAPP e de 1 a 5 visitas (data e hora de cada uma). Pelo botão "Nova avaliação" ou por "Agendar neste turno" na grade, que já preenche local, data e hora.
3. **Rascunho ou liberação.** "Salvar rascunho" não aparece no PDV. "Liberar para o playground" (o OK da Supervisão) faz aparecer.
4. **Confirmação.** Em cada visita da grade, "Confirmar" abre o WhatsApp (wa.me) com a mensagem pronta e registra a data da abertura. Não há confirmação de entrega nem resposta da família no sistema.
5. **Dia da visita.** O PDV lista as visitas de hoje daquela unidade.
6. **Chegada e saída.** O caixa marca as duas.
7. **Avaliação.** Os terapeutas pontuam itens (0 Não, 1 Parcial, 2 Sim) e registram evoluções. Vários autores podem preencher a mesma ficha, em visitas diferentes.
8. **Conclusão.** Um terapeuta conclui pelo PDV, numa visita do dia. Gera o registro oficial de protocolo, marca a avaliação como concluída e cancela as demais visitas sem chegada.
9. **Resultado.** Aparece no prontuário (autor, especialidade, visita e correções), no gráfico por domínio, na linha do tempo ("Equipe do playground") e nas sugestões de metas do plano.
10. **Devolutiva.** O portal promete devolutiva e Plano Terapêutico Individualizado. Essa etapa não é controlada pelo fluxo do playground.

## 4. Regras de negócio

- Máximo de **5 visitas** por avaliação; **uma avaliação em andamento por criança**.
- Visita **sempre de 2 horas**.
- Turnos da grade: **10h–12h, 12h–14h, 14h–16h** (horário do shopping). Horário fora disso aparece em "Fora dos turnos".
- Recomendado **2 crianças por turno**: é só aviso, não bloqueia.
- Não dá para marcar data no passado.
- **Nada passa para o dia seguinte:** chegada, saída, entradas e conclusão precisam ter sido salvas no dia da visita (vale o horário do toque no tablet, não o da chegada à clínica).
- **Prazo da avaliação:** a primeira entrada até **40 minutos** depois da saída.
- Para avaliar, a criança precisa estar marcada como chegada. Saída sem chegada carimba as duas.
- Concluir exige ao menos um item pontuado. Item não respondido é "não observado" (não vira 0 nem meta).
- Corrigir um item cria nova entrada; vale a última e o histórico fica.
- Visita com avaliação registrada não pode ser remarcada nem cancelada.
- Cancelar a última visita ativa cancela a avaliação.

## 5. Status

**Avaliação:** `rascunho` → `liberada` → `concluida`; ou `cancelada`.

**Visita** (calculado na hora, não é gravado, não há rotina agendada):

| Status | Significado |
|---|---|
| Agendada | Dia futuro |
| Aguardando chegada | Hoje, sem chegada |
| No playground | Chegou, ainda no horário |
| Confirmar saída | Passou o fim previsto sem saída |
| Avaliar agora | Saiu há menos de 40 min, sem entrada |
| Atrasada | Saiu há 40 min ou mais, sem entrada |
| Registrada / Registrada com atraso | Tem entrada, dentro ou fora do prazo |
| Não feita | Dia passou, veio e não foi avaliada |
| Faltou | Dia passou sem chegada |
| Cancelada | Removida |

## 6. Tela da Supervisão

1. **Indicador** "Feitas no prazo (mês)", comparado ao mês anterior (conta só visitas com chegada).
2. **Agenda do dia:** dois quadros (um por local) com os turnos. Por criança: Liberar, + Visita, Confirmar/Reenviar (ou "Sem telefone: cadastrar") e X para cancelar.
3. **Precisa de ação agora**, por urgência:

| Item | Ação na linha |
|---|---|
| Avaliação atrasada | nenhuma |
| Falta concluir a avaliação (última visita passou) | Adicionar visita |
| Saída não confirmada | nenhuma |
| Visita sem avaliação | Remarcar |
| Não compareceu | Remarcar |
| Aguardando o OK (rascunho) | Liberar |

Visitas perdidas há mais de 14 dias saem da fila.

4. **Locais** e **Concluídas recentemente**.

## 7. Mensagens à família

**Confirmação (enviada pelo sistema).** Não usa a palavra "playground". Vai para o responsável financeiro com telefone; sem ele, o primeiro com telefone.

> Olá, [responsável]! 💙 Passando para confirmar o agendamento de [criança] na FaçaAmigos: [dia da semana, dd/mm], às [hora], no [local com ponto de referência]. Estamos ansiosos para receber vocês! 🤗 Qualquer dúvida, é só chamar por aqui.

**Marcação das visitas (rascunho proposto, ainda não existe no sistema):**

> Olá, [responsável]! 💙 Vamos marcar as visitas de [criança] na FaçaAmigos? São encontros de brincadeira em que nossa equipe observa e avalia a criança, no [local].
> Sugestão de datas:
> • 1ª visita: [dia, data], às [hora]
> • 2ª visita: [dia, data], às [hora]
> Esses horários funcionam para vocês? Se preferir outro, é só responder por aqui. 🤗

**Card do portal** (texto assinado por Isabella): explica por que o método começa em ambiente naturalístico, onde será, quem observa (Fonoaudiologia, Terapia Ocupacional, Integração Sensorial, Psicopedagogia, Psicologia e demais, conforme disponibilidade) e o que vem depois. Informa avaliações às segundas e quartas, manhã ou tarde. O card some quando a avaliação é concluída ou cancelada.

## 8. Modelo de dados

| Tabela | Conteúdo |
|---|---|
| `playground_locations` | Local e id da unidade no PDV |
| `playground_series` | A avaliação: criança, local, protocolo, nível (1 a 3), total de visitas, status, liberação e conclusão |
| `playground_visits` | Número, início, duração, chegada/saída (com colaborador), cancelamento, confirmação enviada |
| `playground_entries` | Itens pontuados e evoluções, só acréscimo, com autor, especialidade, aparelho e chave de idempotência |
| `protocol_assessments` | Recebe o registro oficial (`source = 'playground'`, um por avaliação) |
| `playground_sla_v` | View do indicador de prazo |

Níveis: 1 (0–18 meses), 2 (18–30 meses), 3 (30–48 meses).

**Acesso (RLS):** gestor e supervisor gerenciam; terapeuta lê só pacientes a que tem acesso; o PDV escreve apenas pelas rotas da ponte; a família não lê as tabelas (o portal busca no servidor só a próxima visita).

Unidades do PDV: Parque Shopping `11111111-1111-1111-1111-111111111111`; Bosque Grão-Pará `5fc99a57-81ee-4232-a105-1fcb4634cef4`.

## 9. Integração com o PDV

Contrato completo em [playground-bridge-contract.md](playground-bridge-contract.md). Todas as chamadas são `POST /api/playground/<ação>`, assinadas com HMAC-SHA256 (janela de 5 min) e idempotentes nas escritas.

| Ação | Função |
|---|---|
| `today` | Visitas de hoje, catálogo de itens, estado das fichas, conclusões pendentes |
| `visit` | Chegada ou saída |
| `entries` | Itens e evoluções (lote de até 50) |
| `conclude` | Conclui a avaliação |
| `transcribe` | Áudio de até ~1 min vira texto de evolução (o áudio não é guardado) |
| `replay` | Reenvio cifrado do que ficou na fila com a clínica fora do ar |

Privacidade: o PDV recebe só primeiro nome (com inicial do sobrenome em homônimos), idade e horário. Nunca nome completo, CID, laudo ou convênio.

Segredos (só os nomes): `PLAYGROUND_BRIDGE_SECRET`, `PLAYGROUND_BRIDGE_PRIVATE_KEY`, `GEMINI_API_KEY`.

## 10. Lacunas da v1 (candidatas à v2)

Observadas na leitura do código, não testadas em produção.

1. A marcação é manual: digitar data e hora de cada visita; não há sugestão automática das 5 datas nem repetição semanal.
2. A escolha de turno pela família chega por WhatsApp e é redigitada; o sistema não guarda a preferência.
3. O portal fala em segundas e quartas, mas o sistema aceita qualquer dia.
4. A confirmação é uma por visita; não há mensagem com todas as datas, nem lembrete, nem resposta da família.
5. O portal mostra a próxima visita mesmo com a avaliação em rascunho (sem o OK).
6. Cancelar uma visita não reduz o total; ela continua contando no limite de 5.
7. A Supervisão não conclui avaliações: com a última visita passada, precisa adicionar outra visita.
8. "Atrasada" e "Saída não confirmada" não têm ação na linha.
9. Não existe botão para cancelar a avaliação inteira (só visita a visita).
10. O banco ainda aceita duração de 15 a 240 min (padrão 60); a regra de 2h está só no sistema.
11. Detalhes do contrato divergentes: `conclude` pode responder `empty` (não listado) e `transcribe` pode responder 422; `conclusionPending` por visita vem sempre falso.

## 11. A definir para a v2

- [ ] Quais problemas a v2 resolve primeiro?
- [ ] A família escolhe horário sozinha ou a Supervisão continua marcando?
- [ ] Dias e turnos válidos por local, e se o limite por turno passa a bloquear.
- [ ] Confirmação e lembrete automáticos ou manuais?
- [ ] A v2 evolui este sistema ou é um sistema novo? O PDV e o contrato atual permanecem?

## 12. Contexto técnico e regras do projeto

- Next.js (App Router), Supabase/Postgres com RLS, Vercel; Gemini na transcrição. Fuso da clínica para todas as regras de dia.
- Telas de operador: a home traz o trabalho, ação no próprio item, uma ação primária, no máximo 3 cliques, erro diz o que fazer, sem jargão.
- Todo indicador precisa de comparativo.
- Código principal: `app/supervisao/playground/`, `app/api/playground/`, `lib/playground/`, `app/familia/metodo-card.tsx`, `lib/portal-metodo-pure.ts`, migrations `supabase/migrations/*playground*.sql`.
