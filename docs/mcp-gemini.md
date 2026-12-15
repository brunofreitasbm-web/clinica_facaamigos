# MCP da clínica para o Gemini (fase 1: somente consulta)

Endereço: `https://sistema.institutofacaamigos.com.br/api/mcp/<MCP_ACCESS_TOKEN>` (Streamable HTTP, sem sessão).

**Ativar:** gerar um token de 64 caracteres (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), cadastrar como `MCP_ACCESS_TOKEN` na Vercel (Production) e fazer redeploy. Sem a variável, ou com token errado, a rota responde 404.
**Trocar o token** (se o link vazar): gerar outro, atualizar na Vercel e no Gemini.

Tools (todas só leitura, prefixo `clinica_`): buscar_paciente, responsavel_do_paciente, datas_do_paciente, fase_do_paciente, plano_e_terapias_do_paciente, status_autorizacao, tempo_de_espera, agenda_do_dia, guias_a_vencer, resumo_kpis, pendencias, atrasos_terapeutas, avaliacoes_naturalisticas, listar_equipe, buscar_faq.

Nunca devolve CPF, telefone, e-mail, endereço, CID, laudo, medicação, carteirinha, notas de evolução ou dados bancários. Mostra nomes de pacientes: quem tem o link vê esses nomes.

## Fase 2: edições (token de escrita)
Um **segundo token**, `MCP_WRITE_TOKEN` (diferente do de leitura), abre a mesma URL com 3 edições além das consultas. Quem usa o link de leitura nunca vê as edições.
- `clinica_registrar_interessado`: cadastra um interessado na fila da recepção (origem `assistente_ia`; recusa telefone repetido em 24 h).
- `clinica_atualizar_interessado`: muda o andamento (em contato, agendado, descartado) e/ou acrescenta observação interna.
- `clinica_confirmar_presenca`: sessão `agendada` vira `confirmada`.
Toda edição mostra uma **prévia** e só grava com `confirmar=true` depois do "sim" do usuário; cada gravação entra em `audit_log` (`via: mcp`). Pendentes: marcar falta, reagendar/cancelar, responder pelo WhatsApp, lembrete de guia.
