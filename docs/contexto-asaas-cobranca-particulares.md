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
