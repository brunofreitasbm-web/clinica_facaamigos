# Migração WhatsApp: Twilio → Cloud API direta da Meta (com Coexistência)

Objetivo: usar o WhatsApp Business no celular **junto** com o CRM no mesmo número.
Não é objetivo reduzir o custo de template de marketing (tarifa da Meta, igual nos dois caminhos).
Fica na Twilio: Voz (TwiML) e OTP (Verify). Só o canal WhatsApp migra.

## Situação
O código está pronto e **desligado**: sem `WHATSAPP_PROVIDER=meta`, tudo continua pela Twilio. O que falta é cadastro na Meta (abaixo).

| Peça | Onde |
|---|---|
| Envio (texto, mídia, modelos, menus) | `lib/whatsapp/meta.ts`, `lib/whatsapp/meta-pure.ts` |
| Modelos: id `HX...` → nome, texto e botões | `lib/whatsapp/meta-content-catalog.json` |
| Webhook (mensagens, status, ecos do celular) | `app/api/webhooks/whatsapp/route.ts` |
| Conferência e cadastro de modelos | `npm run meta:whatsapp` |

Os chamadores continuam usando o id `HX...`. **Modelo novo criado na Twilio precisa entrar no catálogo**, senão o envio pela Meta falha com "não está no catálogo".

## Escolha: com ou sem o celular no mesmo número
| | Coexistência (celular + sistema) | Migração simples (só sistema) |
|---|---|---|
| Quem conecta | Parceiro ou Tech Provider da Meta, via Embedded Signup | Vocês mesmos, no painel da Meta |
| Número | Precisa estar ativo no app WhatsApp Business | Não pode estar no app |
| Cuidado | Abrir o app no celular ao menos a cada 13 dias | Responder sempre pelo sistema |

## Passo a passo na Meta
1. Portfólio empresarial (business.facebook.com) com a **verificação da empresa** concluída.
2. App em developers.facebook.com, tipo Empresa, com o produto **WhatsApp**.
3. WABA (conta do WhatsApp Business) com **forma de pagamento**.
4. **Usuário do sistema** com acesso ao app e à WABA; gerar token permanente com `whatsapp_business_messaging` e `whatsapp_business_management`.
5. Preencher na Vercel: `META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET` (Configurações do app > Básico) e `META_VERIFY_TOKEN` (texto inventado por vocês).
6. Webhook do app: `https://<dominio>/api/webhooks/whatsapp`, com o mesmo `META_VERIFY_TOKEN`. Assinar `messages` e, na coexistência, `smb_message_echoes`. Inscrever o app na WABA.
7. Modelos: `npm run meta:whatsapp` mostra o que falta; `npm run meta:whatsapp -- create --confirm` envia para aprovação. Se a WABA de origem for acessível, `POST /{WABA_DESTINO}/migrate_message_templates` copia os aprovados.

## Virada
1. Testar antes em preview, com o número de teste da Meta.
2. Só seguir com todos os modelos `APPROVED`.
3. Conectar o número na WABA nova (migração ou coexistência). Ele não envia nem recebe até terminar.
4. `WHATSAPP_PROVIDER=meta` em produção e novo deploy.
5. Observar 48 h: entrega, respostas de botão, ecos pausando o bot.

Rollback: voltar a variável só funciona enquanto o número estiver na Twilio.

## Limites conhecidos
- Contato com nome de usuário e telefone oculto chega sem número; o sistema registra o aviso no log e a resposta sai pelo celular.
- A mídia recebida expira na Meta. Documentos tratados pelos bots são copiados para o bucket; o que ficar só na conversa deixa de abrir depois do prazo.
- Mídia recebida antes da virada continua sendo baixada da Twilio: não encerrar a conta.
- `supabase/functions/twilio-inbound-fallback` só vale para a Twilio. Na Meta, o reenvio automático cobre a queda.
- Ficam na Twilio: SMS, OTP (Verify) e Voz. A conta também é usada pelo outro sistema.
