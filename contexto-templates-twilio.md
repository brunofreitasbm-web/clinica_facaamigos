# Contexto: templates Twilio do chatbot WhatsApp (FaçaAmigos)

Extraído do código do repositório (branch `main`, 0a5ef59). A conta Twilio **não** foi consultada: corpo cadastrado, status de aprovação na Meta e ContentSids reais precisam ser conferidos no console.

## 1. Como funciona

- API: Twilio Content API. Cada template tem um ContentSid (`HX...`), idioma `pt_BR`.
- Envio: `messages.create({ from: "whatsapp:+55...", to: "whatsapp:+55...", contentSid, contentVariables: JSON.stringify({"1": "..."}), statusCallback })`.
- Com `contentSid`, o texto livre é ignorado; ele só é gravado no histórico.
- Fora da janela de 24h só template aprovado envia (erros `63016`/`63024`).
- Marca: `FaçaAmigos - Centro de Terapia Comportamental` (abaixo, `{MARCA}`).
- A conta Twilio é compartilhada com Playground/Circuito. Prefixo da clínica: `fa_clinica_`.
- Regra da Meta seguida no projeto: corpo aprovado não começa nem termina com variável, sem variáveis coladas; template aprovado não se edita (cria-se nova versão).
- Aprovação: categoria `UTILITY`, `allow_category_change: false`.
- Variáveis de ambiente: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_NUMBER`, `TWILIO_PHONE_NUMBER`, `APP_URL`.
- Webhooks: entrada `/api/webhooks/twilio`; status `/api/webhooks/twilio/status`.

## 2. Templates com texto definido no código (Meta, UTILITY)

### 2.1 Oferta da 1ª avaliação
- Nome: `fa_clinica_plano_autorizado` (Content: `..._v1`) · env `TWILIO_EVAL_OFFER_TEMPLATE_CONTENT_SID` · categoria interna `agendamento_avaliacao`
- Tipo `twilio/quick-reply`. `1` = responsável, `2` = criança
- Botões: `Quero agendar` (`eval_yes`), `Agora não` (`eval_no`)

```
Olá, {{1}}! 💙

O plano de saúde autorizou o atendimento de {{2}} no FaçaAmigos.

Podemos agendar a 1ª avaliação agora? Toque em uma das opções abaixo.

{MARCA}
```

### 2.2 Lembrete (24h sem resposta)
- `fa_clinica_lembrete_agendamento` (`..._v1`) · env `TWILIO_EVAL_REMINDER_TEMPLATE_CONTENT_SID` · `lembrete_avaliacao`
- `twilio/quick-reply`. `1` = responsável, `2` = criança
- Botões: `Ver horários` (`eval_yes`), `Agora não` (`eval_no`)

```
Olá, {{1}}! 💙

Ainda aguardamos sua resposta para agendar a 1ª avaliação de {{2}}, autorizada pelo plano de saúde. Toque em uma das opções abaixo.

{MARCA}
```

### 2.3 Confirmação da avaliação
- `fa_clinica_avaliacao_confirmada_v3` · env `TWILIO_EVAL_CONFIRM_TEMPLATE_CONTENT_SID` · `confirmacao_d1`
- `twilio/text`. `1` = responsável, `2` = criança, `3` = data curta ("sex, 30/10 às 14h30")
- Remarcação não usa o template (vai em texto livre).

```
Olá, {{1}}! 💙

✅ Agendamento confirmado!
A 1ª avaliação de {{2}} será em {{3}}.

⏰ Chegue 15 minutos antes.
📂 Traga documento com foto e laudos, exames ou relatórios anteriores.

{MARCA}
```

### 2.4 Abertura de contato
- `fa_clinica_abertura_contato` (`..._v1`) · env `TWILIO_CONTACT_OPENER_TEMPLATE_CONTENT_SID` · `abertura_contato`
- `twilio/text`, sem variáveis

```
Olá! 💙

Aqui é do FaçaAmigos. Temos um assunto para tratar com você e queremos conversar com calma, por aqui mesmo.

Pode responder esta mensagem? Assim abrimos a conversa e a nossa equipe segue com você. 🙂

{MARCA}
```

## 3. Conteúdos de sessão (sem aprovação da Meta)

### 3.1 Lista de horários
- `fa_clinica_lista_horarios_v1` · env `TWILIO_EVAL_SLOTLIST_CONTENT_SID` · `twilio/list-picker`
- Corpo: `{{1}}\n\n{MARCA}` · botão `Ver horários`
- Itens: `{{2}}` (`slot_1`), `{{3}}` (`slot_2`), `{{4}}` (`slot_3`), `Ver outros horários` (`none`)
- `1` = texto de abertura; `2`–`4` = horários (máx. 24 caracteres)

### 3.2 Menu principal
- `fa_clinica_menu_inicial_v1` · env `TWILIO_WELCOME_MENU_CONTENT_SID` · coluna `chatbot_settings.welcome_menu_content_sid` · `twilio/list-picker` · botão `Ver opções`

```
Olá! 💙 Boas-vindas ao *{MARCA}*! 🧩

Como podemos te ajudar hoje? Toque em *Ver opções* e escolha uma delas. ✨
```

| id | título | descrição |
|---|---|---|
| menu_particular | Atendimento particular | Como funciona e valores |
| menu_plano | Plano de saúde | Agendar com a guia do convênio |
| menu_terapias | Terapias que atendemos | Conheça nossas especialidades |
| menu_conhecer | Quero conhecer a clínica | Endereço e horários |
| menu_duvidas | Dúvidas | Pergunte o que quiser |
| menu_curriculo | Currículos | Trabalhe com a gente |
| menu_outros | Outros assuntos | Falar com a nossa equipe |

### 3.3 Submenu Particular
- `fa_clinica_menu_particular_v1` · env `TWILIO_PARTICULAR_MENU_CONTENT_SID` · coluna `particular_menu_content_sid` · `twilio/list-picker` · botão `Ver opções`

```
Que bom ter vocês por aqui! 💙
O que você gostaria de saber sobre o atendimento *particular*? 🌱
```

| id | título | descrição |
|---|---|---|
| part_como_funciona | Como funciona | Da avaliação às sessões |
| part_valores | Valores das sessões | Planos mensais |
| part_agendar | Agendar avaliação | Nossa equipe marca para você |
| part_humano | Falar com atendente | Atendimento humano |
| nav_back | ↩ Voltar ao menu | |

### 3.4 Botão voltar
- `fa_clinica_menu_voltar_v1` · env `TWILIO_NAV_BACK_CONTENT_SID` · coluna `nav_back_content_sid` · `twilio/quick-reply`
- Corpo `{{1}}` (texto da tela) · botão `↩ Voltar ao menu` (`nav_back`)

### 3.5 Ações do Particular
- `fa_clinica_menu_particular_acoes_v1` · env `TWILIO_PARTICULAR_ACTIONS_CONTENT_SID` · coluna `particular_actions_content_sid` · `twilio/quick-reply`
- Corpo `{{1}}` · botões `Agendar avaliação` (`part_agendar`), `↩ Voltar` (`nav_back`)

Respostas chegam ao webhook em `ListId` / `ButtonPayload`. Sem o SID, o bot usa texto numerado.

## 4. Templates que o código usa, mas cujo corpo NÃO está definido nele

Pegar o corpo aprovado no console Twilio. "Variáveis" é o que o código envia.

| Categoria | Env `TWILIO_..._CONTENT_SID` | Variáveis enviadas |
|---|---|---|
| convite_portal (marketing) | PORTAL_INVITE_TEMPLATE | 1 responsável, 2 criança, 3 link |
| nps | NPS_TEMPLATE | 1 responsável, 2 criança, 3 "FaçaAmigos", 4 link `/familia/pesquisa` |
| falta | ABSENCE_TEMPLATE | 1 responsável, 2 criança, 3 dia, 4 hora, 5 "Recepção" |
| triagem_convenio | INTAKE_TEMPLATE | 1 convênio, 2 criança |
| reuniao_responsavel | MEETING_TEMPLATE | 1 "Responsável", 2 paciente, 3 data **ou** "FaçaAmigos" (ver alertas) |
| devolutiva_paciente | PATIENT_FEEDBACK_TEMPLATE | 1 "Responsável", 2 paciente, 3 data |
| abertura_documentos | DOCUMENTS_OPENER_TEMPLATE | 1 "do(a) Nome" ou "da criança" |
| otp_whatsapp (autenticação) | OTP_WHATSAPP_TEMPLATE | 1 código |
| otp | OTP_TEMPLATE | sem chamada no código |
| pre_anamnese | ANAMNESIS_TEMPLATE | sem envio no código |
| renovacao_guia | RENEWAL_TEMPLATE | só envio manual |

### Texto de referência no código (pode diferir do aprovado)

**convite_portal** (o código diz ser igual ao aprovado):
```
Olá, {{1}}. Aqui é a Isabella, do FaçaAmigos. A próxima etapa do Método FaçaAmigos para {{2}} está no Portal da Família, e lá tem um cupom de boas-vindas para o Playground e o Circuito (segunda a quinta). Acesse: {{3}}
Se não quiser receber mensagens, responda PARAR.
```

**abertura_documentos** (o código exige igualdade com a Twilio):
```
Olá! Aqui é da FaçaAmigos. 💙

Estamos cuidando do pedido de autorização {{1}} junto ao plano de saúde e precisamos conferir com você algumas informações e documentos para dar andamento.

Pode responder esta mensagem para conversarmos por aqui? 🙂
```

**triagem_convenio** (texto livre de reserva; `{{1}}` convênio, `{{2}}` criança):
```
Olá! 💙 Boas-vindas ao *FaçaAmigos*!

Recebemos do *{{1}}* o encaminhamento de *{{2}}*. 🧩

Para agendar, envie foto ou PDF dos documentos:
1️⃣ *Laudo Médico*
2️⃣ *Carteirinha do Plano* (frente e verso, ou PDF)
3️⃣ *Guia / Autorização do Plano* — se já tiver (não é obrigatória; sem ela, a autorização é feita aqui na clínica)

Ao terminar, responda *PRONTO*. (Ou *PARAR* para encerrar).
```

**nps** (texto livre de reserva):
```
Olá, {{1}}! Como foi a experiência na 1ª Avaliação/Anamnese de {{2}}? Por favor, responda nossa pesquisa de satisfação: {{4}}
```

**otp_whatsapp** (texto do SMS de reserva):
```
Seu código de acesso ao Portal da Família FaçaAmigos é: {{1}}

Ele expira em 5 minutos. Não compartilhe este código.
```

## 5. Alertas

1. `reuniao_responsavel` usa um só template com `{{3}}` diferente: data na confirmação, "FaçaAmigos" no convite da supervisão. Um dos dois sai sem sentido.
2. O envio manual de modelo na tela de Atendimento não passa variáveis; templates com variáveis (renovação, reunião, devolutiva, NPS, triagem) tendem a falhar ou sair incompletos.
3. A tabela `message_templates` no banco tem textos próprios, que não são o que a Twilio envia.
4. `scripts/create-twilio-content-template.ts` cria um template avulso de assinatura de termo (`termo_assinatura_digital_*`).
