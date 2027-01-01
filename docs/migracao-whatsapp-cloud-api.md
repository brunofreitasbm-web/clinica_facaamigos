# Migração WhatsApp: Twilio → Cloud API direta da Meta

Decisão (28/12/2026): **migração simples** (número só no sistema, sem o celular), **clínica primeiro**, empresa já verificada na Meta.
Não é objetivo reduzir o custo de template de marketing (tarifa da Meta, igual nos dois caminhos).
O código de acesso (OTP) é gerado pelo sistema (não usa Twilio Verify) e sai pelo provedor de WhatsApp ativo ou por e-mail, sem SMS de reserva (decisão de 01/01/2027). A ligação de emergência pela Twilio foi removida na mesma data; as tabelas `voice_emergency_*` continuam no banco. Manter `TWILIO_OTP_WHATSAPP_TEMPLATE_CONTENT_SID` mesmo sem a Twilio: é o identificador do modelo no catálogo da Meta.

## Situação
A clínica usa a Meta em produção desde 29/12/2026 (`WHATSAPP_PROVIDER=meta`). Sem a variável, tudo volta pela Twilio.

| Peça | Onde |
|---|---|
| Envio (texto, mídia, modelos, menus) | `lib/whatsapp/meta.ts`, `lib/whatsapp/meta-pure.ts` |
| Modelos: id `HX...` → nome, texto e botões | `lib/whatsapp/meta-content-catalog.json` |
| Webhook (mensagens, status, ecos do celular) | `app/api/webhooks/whatsapp/route.ts` |
| Conferência e cadastro de modelos | `npm run meta:whatsapp` |

Os chamadores continuam usando o id `HX...`. **Modelo novo criado na Twilio precisa entrar no catálogo**, senão o envio pela Meta falha com "não está no catálogo".

## O número não precisa sair da Twilio
Desde o fim de 2026 a Meta separa a **conta do WhatsApp** (o número) da **conta de mensagens** (modelos e cobrança). O mesmo número atende mais de um sistema, e [migrar número entre parceiros deixou de existir](https://developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution). Para nós: criar uma conta de mensagens própria e ligá-la ao número que já está na Twilio.

- **Condição:** a conta do WhatsApp do número precisa estar no portfólio da empresa. Se estiver em outro portfólio, o número não muda de lugar: pedir ajuda à Twilio antes de qualquer passo.
- **Conferido em 28/12/2026:** os dois números estão no portfólio da empresa, com a Twilio como parceira. O do **Playground está vinculado à conta do WhatsApp da clínica**: o que for configurado na conta vale para os dois.
- **Mensagem recebida chega aos dois sistemas**, salvo se houver roteamento. Com a Twilio ativa, o webhook da Meta descarta. Com a Meta ativa, a cópia da Twilio espera 1 a 2 minutos na fila e só é respondida se não veio também pela Meta (`lib/whatsapp/shared-number-pure.ts`).
- **Não apagar o remetente na Twilio** antes de estabilizar: ele é o caminho de volta.

## Escolha: com ou sem o celular no mesmo número
| | Coexistência (celular + sistema) | Migração simples (só sistema) |
|---|---|---|
| Quem conecta | Parceiro ou Tech Provider da Meta, via Embedded Signup | Vocês mesmos, no painel da Meta (**escolhida**) |
| Número | Precisa estar ativo no app WhatsApp Business | Não pode estar no app |
| Cuidado | Abrir o app no celular ao menos a cada 13 dias | Responder sempre pelo sistema |

## Passo a passo na Meta
1. Portfólio empresarial (business.facebook.com) com a **verificação da empresa** concluída.
2. App em developers.facebook.com, tipo Empresa, com o produto **WhatsApp**.
3. Conta de mensagens própria (o id dela é o `META_WABA_ID`), com **forma de pagamento** e ligada à conta do WhatsApp do número da clínica.
4. **Usuário do sistema** com acesso ao app e à WABA; gerar token permanente com `whatsapp_business_messaging` e `whatsapp_business_management`.
5. Preencher na Vercel: `META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET` (Configurações do app > Básico) e `META_VERIFY_TOKEN` (texto inventado por vocês).
6. Webhook do app: `https://<dominio>/api/webhooks/whatsapp`, com o mesmo `META_VERIFY_TOKEN`. Assinar `messages` e, na coexistência, `smb_message_echoes`. Inscrever o app na WABA.
7. Modelos: `npm run meta:whatsapp` mostra o que falta; `npm run meta:whatsapp -- create --confirm` envia para aprovação. Se a WABA de origem for acessível, `POST /{WABA_DESTINO}/migrate_message_templates` copia os aprovados.

## Virada
1. Testar antes em preview, com o número de teste da Meta.
2. Só seguir com todos os modelos `APPROVED`.
3. Em Contas do WhatsApp > Roteamento de conversas, se existir configuração: criar um **grupo de roteamento alternativo só com o número da clínica** e o nosso app como principal em todas as entradas de mensagem. **Não mudar o padrão da conta**: ele também vale para o Playground, que continua na Twilio.
4. `WHATSAPP_PROVIDER=meta` em produção e novo deploy.
5. Observar 48 h: entrega, respostas de botão, ecos pausando o bot.

Rollback: voltar a variável, publicar e desfazer o passo 3. Funciona enquanto o remetente existir na Twilio.

## Limites conhecidos
- Contato com nome de usuário e telefone oculto chega sem número; o sistema registra o aviso no log e a resposta sai pelo celular.
- A mídia recebida expira na Meta. Documentos tratados pelos bots são copiados para o bucket; o que ficar só na conversa deixa de abrir depois do prazo.
- Mídia recebida antes da virada continua sendo baixada da Twilio: não encerrar a conta.
- `supabase/functions/twilio-inbound-fallback` só vale para a Twilio. Na Meta, o reenvio automático cobre a queda.
- A conta da Twilio também é usada pelo Playground, até ele migrar.
