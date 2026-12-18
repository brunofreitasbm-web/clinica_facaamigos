# MCP da clínica para o Gemini e o Muse (fase 1: consulta · fase 2: edições · fase 3: envio de WhatsApp)

Endereço: `https://sistema.institutofacaamigos.com.br/api/mcp/<TOKEN>` (Streamable HTTP, sem sessão). O token vai **no final do endereço**; sem ele (`/api/mcp`) a rota responde 404. O que o link permite depende de qual token ele leva (consulta, escrita ou envio).

**Ativar:** gerar um token de 64 caracteres (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), cadastrar como `MCP_ACCESS_TOKEN` na Vercel (Production) e fazer redeploy. Sem a variável, ou com token errado, a rota responde 404.
**Trocar o token** (se o link vazar): gerar outro, atualizar na Vercel e no Gemini.

Tools (todas só leitura, prefixo `clinica_`): buscar_paciente, responsavel_do_paciente, datas_do_paciente, fase_do_paciente, plano_e_terapias_do_paciente, status_autorizacao, tempo_de_espera, agenda_do_dia, guias_a_vencer, resumo_kpis, pendencias, atrasos_terapeutas, avaliacoes_naturalisticas, listar_equipe, buscar_faq.

Nunca devolve CPF, telefone, e-mail, endereço, CID, laudo, medicação, carteirinha, notas de evolução ou dados bancários. Mostra nomes de pacientes: quem tem o link vê esses nomes.

## Três níveis de token
| Variável | O que o link permite |
| --- | --- |
| `MCP_ACCESS_TOKEN` | só consulta |
| `MCP_WRITE_TOKEN` | consulta + as 3 edições da fase 2 |
| `MCP_SEND_TOKEN` | consulta + edições + envio de WhatsApp (fase 3) |

Cada nível tem o **seu próprio valor**. A rota confere do mais alto para o mais baixo (envio, escrita, consulta): se dois tokens forem configurados com o mesmo valor, vale o nível mais alto. Por isso nunca repita o mesmo valor em dois níveis.

## Fase 2: edições (token de escrita)
Um **segundo token**, `MCP_WRITE_TOKEN` (diferente do de leitura), abre a mesma URL com 3 edições além das consultas. Quem usa o link de leitura nunca vê as edições.
- `clinica_registrar_interessado`: cadastra um interessado na fila da recepção (origem `assistente_ia`; recusa telefone repetido em 24 h).
- `clinica_atualizar_interessado`: muda o andamento (em contato, agendado, descartado) e/ou acrescenta observação interna.
- `clinica_confirmar_presenca`: sessão `agendada` vira `confirmada`.
Toda edição mostra uma **prévia** e só grava com `confirmar=true` depois do "sim" do usuário; cada gravação entra em `audit_log` (`via: mcp`). Pendentes: marcar falta, reagendar/cancelar, lembrete de guia.

## Fase 3: envio de WhatsApp (token de envio)
Um **terceiro token**, `MCP_SEND_TOKEN`, abre a mesma URL com tudo da fase 2 e mais **uma** ferramenta que manda mensagem de verdade para a família pelo WhatsApp da clínica. Use esse link só no agente de quem pode cobrar famílias (ex.: supervisão); o link de leitura e o de escrita nunca enxergam o envio.

**Variáveis na Vercel (Production), depois redeploy**
- `MCP_SEND_TOKEN`: 64 caracteres, diferente dos outros dois. Só na Vercel, nunca no repositório nem no chat.
- `TWILIO_DOCUMENT_REQUEST_TEMPLATE_CONTENT_SID`: o template de "documento pendente" já aprovado no WhatsApp. Serve para o caso em que a janela de 24 h da família está fechada. **Sem ele, a cobrança fora da janela de 24 h é recusada** (a ferramenta avisa e não envia).
- `MCP_SEND_DAILY_CAP`: limite de envios por dia. Padrão 30.

**Ferramenta: `clinica_cobrar_documento_whatsapp`** (paciente + um dos modelos fixos de cobrança: laudo, pedido médico, carteirinha, documento do responsável, certidão, comprovante de residência). Não existe texto livre: só os modelos da clínica.

**Fluxo em duas etapas**
1. O agente chama a ferramenta **sem código**. Ela devolve a **prévia**: nome do responsável, texto exato da mensagem e se a janela de 24 h está aberta, mais um `codigo_confirmacao`.
2. Depois do "sim" do usuário, o agente chama de novo com esse `codigo_confirmacao`. O código vale **5 a 10 minutos** e está ligado àquele paciente e àquele documento: não serve para outro paciente, outro documento nem depois de vencer. Não existe `confirmar=true` nesta ferramenta.

**Travas (o servidor confere; não dependem do agente)**
- Responsável que mandou PARAR (`whatsapp_opt_outs`): recusa.
- Mesmo documento, mesmo paciente, nas últimas **24 h**: recusa (a fila da recepção já mostra "já cobrado em…").
- Só em horário de atendimento da clínica (seg a sex 8h às 18h, sáb 8h às 11h45).
- Limite diário de envios (`MCP_SEND_DAILY_CAP`).
- Janela de 24 h fechada: só com o template aprovado; senão recusa e orienta deixar uma nota para a recepção.
- O telefone **nunca** aparece na resposta do MCP; o servidor localiza o número do responsável sozinho.
- Cada envio grava no `audit_log` (`via: mcp`) **antes** de enviar, entra no chat da recepção como mensagem do assistente e marca `documento_pendente:<modelo>`, igual à cobrança manual.
- Se o WhatsApp falhar, a resposta diz que **falhou**; nunca "enviado".

**Trocar ou revogar o token de envio:** gerar outro valor, atualizar `MCP_SEND_TOKEN` na Vercel, redeploy e atualizar o link no agente. Para desligar o envio por completo, apague `MCP_SEND_TOKEN` na Vercel e faça redeploy: o link antigo passa a responder 404.
