# Contexto: cobrança dos particulares via Asaas

Entregue no PR #357 (squash na `main`, junto do #356, baixa de sessões do particular). Migration `20261214160000_asaas_cobranca.sql` aplicada no Supabase da clínica (`vththexblpxwocbowhsv`) em 2026-12-14.

## O que é
Boleto (com PIX) por fatura de `contract_invoices`, emitido e baixado automaticamente pelo Asaas. Tudo fica no menu **Supervisão > Particular**, aba **Cobrança (Asaas)** (`/supervisao/particulares/cobranca`). Nada em Gestor > Configurações.

## Fluxo
1. Job existente `generate_package_invoices_monthly` (dia 1, 06h) cria a fatura do pacote mensal. Contrato avulso (Encontro, avaliação neuro) gera fatura pelo botão "Gerar Fatura do Mês". Dar baixa numa sessão de plano avulso cria uma fatura de vencimento hoje+3 (`appointment_id` único: uma cobrança por sessão); desfazer a baixa cancela a cobrança aberta.
2. Cron `asaas_tick` (pg_cron, 15 min, `POST /api/asaas/tick`, header `x-cron-secret`):
   - emite boleto das faturas particulares abertas, sem cobrança e sem erro anterior, que vencem em até 10 dias;
   - concilia até 30 faturas abertas consultando o Asaas (rede de segurança do webhook).
3. Webhook `POST /api/webhooks/asaas` (header `asaas-access-token` = `asaas_config.webhook_token`): `PAYMENT_RECEIVED/CONFIRMED` → pago; `OVERDUE` → atrasado; `DELETED/REFUNDED` → cancelado; `RESTORED` → pendente.
4. Fatura paga nunca muda por evento do Asaas (`podeMudar` em `lib/asaas/pure.ts`). Baixa manual (`markInvoicePaid`) grava `paid_method='manual'` e cancela o boleto aberto no Asaas.

## Pagador
Responsável com `is_financial` e CPF em `guardians`; senão qualquer responsável com CPF; senão o próprio paciente. Sem CPF, o erro pede para completar o cadastro. O cliente Asaas é reutilizado via `patients.asaas_customer_id`.

## Arquivos
- `lib/asaas/client.ts`: config cifrada, cliente REST (sandbox/produção). A chave reaproveita a cifra da NFS-e (`lib/nfse/config.ts`), derivada da `SUPABASE_SERVICE_ROLE_KEY`: trocar essa chave exige reenviar a chave do Asaas.
- `lib/asaas/cobrar.ts`: `emitirBoleto` (idempotente; grava só se a fatura ainda não tem cobrança, a duplicada é cancelada) e `cancelarBoleto`.
- `lib/asaas/sync.ts`: aplica status na fatura. `lib/asaas/pure.ts`: regras puras, testadas em `tests/asaas-pure.test.ts`.
- `app/api/asaas/tick/route.ts`, `app/api/webhooks/asaas/route.ts`; `/api/asaas` está em `PUBLIC_PREFIXES` (`lib/public-paths.ts`).
- `app/supervisao/particulares/cobranca/*`: aba de configuração (`conectarAsaas` valida a chave, registra o webhook e salva).
- `app/supervisao/contratos/{actions,invoice-actions,page}`: `gerarBoleto`, botão "Gerar boleto" → "Abrir boleto" + "Copiar PIX".
- `app/supervisao/particulares/actions.ts`: cobrança por sessão avulsa.

## Banco
`asaas_config` (só service_role), `patients.asaas_customer_id`, `contract_invoices.{asaas_payment_id, asaas_status, invoice_url, asaas_error, appointment_id}` (índices únicos parciais), cron `asaas_tick`.

## Pendências
- **Ativar:** colar a chave do sandbox na aba e clicar em "Conectar e testar"; gerar um boleto de teste e simular o pagamento. Só depois trocar para produção.
- Não há "Cobrar" avulso para consulta/avaliação sem contrato; só por contrato avulso.
- Link do boleto não é enviado por WhatsApp (o Asaas avisa por e-mail/SMS).
- NFS-e continua manual (fatura paga entra na lista "Notas fiscais").
- Corrida botão x cron: a cobrança duplicada é cancelada logo depois; se o cancelamento falhar, fica uma cobrança extra aberta no Asaas.
- Nada foi testado contra o Asaas real; latência não medida.

## Régua de avisos (Fase 1 do plano de cobrança)
- Migration `20261214170000_invoice_reminders.sql` (**ainda não aplicada**): `invoice_reminders` com único `(invoice_id, kind)`; nenhum aviso sai duas vezes.
- `lib/asaas/regua-pure.ts` decide o aviso: `emitida` (boleto novo), `d-3`, `d+1` (atraso), `d+7_escalar` (só marca na fila da supervisão, não escreve à família). Um aviso por rodada, o mais grave devido.
- `asaas_tick` envia até 15 avisos por rodada (`lib/asaas/avisar.ts`, WhatsApp via `sendWhatsApp`). Falha só tenta de novo depois de 6 h. Sem telefone: grava `sem_telefone` e a fila mostra "Falta o telefone".
- Fila **Cobrar hoje** no topo da aba Pendências de `/supervisao` (vencidas e que vencem em até 3 dias): ação única "Reenviar link" (gera o boleto se faltar).
- **Templates Twilio a criar e aprovar (UTILITY, pt_BR)**; sem o SID, o envio responde "Modelo ainda não aprovado" e nada é enviado:
  - `fa_clinica_cobranca_emitida` → env `TWILIO_COBRANCA_EMITIDA_TEMPLATE_CONTENT_SID`
  - `fa_clinica_cobranca_lembrete` → `TWILIO_COBRANCA_LEMBRETE_TEMPLATE_CONTENT_SID`
  - `fa_clinica_cobranca_atraso` → `TWILIO_COBRANCA_ATRASO_TEMPLATE_CONTENT_SID`
  - Variáveis: `1` responsável, `2` criança, `3` valor, `4` vencimento (dd/mm), `5` link. Corpo não começa nem termina com variável. Exemplo (emitida): "Olá, {{1}}! A cobrança de {{2}} no valor de {{3}} vence em {{4}}. Para pagar por PIX ou boleto, acesse: {{5}} Dúvidas? É só responder esta mensagem. FaçaAmigos".
- Pendente: "Cobrar" avulso (consulta/avaliação sem contrato) a partir do atendimento.

## Painel de recebimentos e estorno (Fase 3)
- Migration `20261214200000_particular_recebimentos_view.sql` (**não aplicada**): view `metabase_particular_recebimentos` (por mês de vencimento, com o mês anterior ao lado). Sem ela a aba mostra "Os números de recebimentos ainda não foram ativados".
- Aba **Recebimentos** em Supervisão > Particular (`/supervisao/particulares/painel`): recebido no mês, % em atraso, prazo médio para pagar e saldo do Asaas, todos com comparativo; abaixo, famílias com cobrança vencida. Saldo vem de `GET /finance/balance` com cache de 5 min por instância; falha do Asaas mostra "—".
- **Estornar** na fatura paga por PIX ou cartão pelo Asaas (confirmação em 2 passos, `estornarFatura`): `POST /payments/{id}/refund`, fatura vira cancelada. Bloqueia se há NFS-e autorizada. Boleto e baixa manual não estornam. **Não testado no sandbox.**
- Fora desta fase: alerta de divergência no tick. A conciliação já aplica o pagamento do Asaas em fatura aberta, e a baixa manual já cancela o boleto, então o caso que sobra (fatura cancelada aqui e paga lá) é raro e fica anotado.

## NFS-e automática (Fase 4)
- Migration `20261214210000_nfse_auto.sql` (**não aplicada**): `nfse_config.emitir_automatico` (padrão desligado), `contract_invoices.nfse_auto_tentada_em` e `nfse_auto_error`.
- O gestor liga em Configurações > Nota Fiscal ("Emitir a nota sozinha quando a mensalidade for paga"). Ligado, o `asaas_tick` emite até 3 notas por rodada das faturas particulares pagas nos últimos 30 dias (`lib/nfse/auto.ts`, regra em `lib/nfse/auto-pure.ts`).
- Cada fatura é tentada **uma única vez** pelo automático (reserva `nfse_auto_tentada_em` antes de emitir, então dois ticks não repetem). Falha vira texto em `nfse_auto_error` e aparece no botão da lista "Notas fiscais" de Contratos, onde a supervisão tenta de novo.
- **O ambiente continua `HOMOLOGACAO` (`AMBIENTE` em `lib/nfse/dps.ts`): as notas não têm valor fiscal.** Trocar `AMBIENTE` muda também o endereço da Receita e os textos da tela. Antes: uma nota de teste autorizada.
- DPS no leiaute 1.02 (NT 009): a homologação recusa o 1.01 desde 07/12/2026 e a produção só aceita o 1.02 em `sefin.nfse.gov.br/v2`. ME/EPP informa `aliquota_simples` (`pTotTribSN`).
- **Até 01/03/2027** o Simples fora do regime regular não destaca IBS/CBS (Ato Conjunto RFB/CGIBS nº 27/2026). A partir daí a DPS precisa do grupo `IBSCBS`, com NBS, CST, cClassTrib e cIndOp do contador: **não feito**.
- Não feito: enviar a nota à família por e-mail. Hoje só o XML é guardado; falta gerar o PDF/DANFSe.

## Aceite de pagamento recorrente por link (desenho; desligado)
Decisões do dono: habilitar chave PIX e pedir PIX Automático ao gerente do Asaas; a clínica paga a taxa do cartão; **todo aceite da família é por link enviado por e-mail ou WhatsApp, nunca pelo Mural**.

**Estado da conta Asaas em 14/12/2026 (consulta só leitura):** conta ainda não aprovada (documentação e conta bancária pendentes), sem chave PIX, PIX Automático sem permissão (403), assinaturas e cartão disponíveis. Nenhuma cobrança criada. Taxas: boleto e PIX R$ 0,99 (R$ 1,99 após 14/03/2027); cartão à vista 1,99% promocional (2,99% depois) + R$ 0,49.

**Fluxo**
1. Supervisão, no contrato, escolhe "Pedir pagamento automático" (uma ação) e a forma liberada. O sistema gera um link único (256 bits, só o hash fica no banco, vale 7 dias) e envia ao responsável financeiro por e-mail e, se houver modelo aprovado, por WhatsApp. Reenviar cancela o link anterior.
2. A família abre o link (sem login), vê o resumo (valor, dia do mês, forma, como cancelar) e toca em **Aceitar**. Registramos data, IP e aparelho.
3. Cartão recorrente: o aceite leva à tela segura do Asaas para digitar o cartão (assinatura mensal); o número nunca passa pelo nosso sistema. PIX Automático: o aceite leva à autorização no app do banco.
4. A baixa continua pelo webhook existente. Cancelar é por outro link no mesmo e-mail/mensagem ou pela clínica.

**Já neste PR:** migration `20261214230000_payment_consents.sql` (**aplicada em 14/12/2026**: tabela `payment_consents` e a chave `asaas_config.aceite_recorrente_ativo`, padrão desligada) e as regras puras testadas em `lib/asaas/aceite-pure.ts` (token, prazo, situação do link, "pode oferecer?", resumo).

**Falta (só depois de o Asaas aprovar a conta):** página pública do link, envio por e-mail/WhatsApp (modelo novo na Meta), chamadas ao Asaas (assinatura de cartão e autorização de PIX Automático, cujo contrato exato só dá para validar com a permissão liberada) e o botão na supervisão.

## Mensalidade, desconto de pontualidade e saldo de sessões
Migration `20261214240000_particular_mensalidade_saldo.sql` (**não aplicada**; o código novo depende dela, por isso o PR não deve ir para a `main` antes).
- **Padrão da clínica:** Gestor > Configurações > Mensalidade particular (`particular_billing_config`): vencimento e desconto % até o dia X. O contrato pode abrir exceção (`patient_contracts.desconto_pct/desconto_ate_dia`).
- **Fatura:** `amount` é o valor cheio; `desconto_pct/desconto_ate` guardam o desconto vigente e `paid_amount` o valor recebido. Boleto/PIX vai ao Asaas com `discount` (PERCENTAGE, `dueDateLimitDays`); depois do limite cobra o valor cheio.
- **Forma de pagamento** (`patient_contracts.payment_method`, escolhida no card do paciente): `asaas_boleto_pix`, `cartao_clinica`, `link_recorrente` (bloqueada até o Asaas aprovar a conta) e `direto`. `cartao_clinica` e `direto` não geram boleto; o supervisor usa "Confirmar recebimento" (`markInvoicePaid`) com a data real, que decide o desconto.
- **Saldo acumulado** (`package_session_credits` − sessões realizadas sem avaliação desde o primeiro crédito): boleto/PIX e link creditam ao gerar a fatura; cartão da clínica e direto, só ao confirmar o recebimento. Sessão passada sem check-out aparece no checklist para a supervisão marcar presença (vira realizada; desfazer volta a "confirmada"). Saldo baixo ou zerado só avisa (card do paciente e após o check-out do terapeuta), não bloqueia.
- **Não feito:** item "Pacote zerado: Renovar" na fila da supervisão; KPI de descontos concedidos em Recebimentos; lembrete "pague até o dia X" na régua (precisa de template Twilio novo); `particular_package_balance` como view (o saldo é calculado em `lib/particular-saldo.ts`).
- Latência: o card do paciente ganha 2 consultas em paralelo (saldo e config) e 1 depois dos contratos (faturas abertas de quem paga na clínica). Não medido.
