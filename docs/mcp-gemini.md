# MCP da clínica para o Gemini (fase 1: somente consulta)

Endereço: `https://sistema.institutofacaamigos.com.br/api/mcp/<MCP_ACCESS_TOKEN>` (Streamable HTTP, sem sessão).

**Ativar:** gerar um token de 64 caracteres (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), cadastrar como `MCP_ACCESS_TOKEN` na Vercel (Production) e fazer redeploy. Sem a variável, ou com token errado, a rota responde 404.
**Trocar o token** (se o link vazar): gerar outro, atualizar na Vercel e no Gemini.

Tools (todas só leitura, prefixo `clinica_`): buscar_paciente, responsavel_do_paciente, datas_do_paciente, fase_do_paciente, plano_e_terapias_do_paciente, status_autorizacao, tempo_de_espera, agenda_do_dia, guias_a_vencer, resumo_kpis, pendencias, atrasos_terapeutas, avaliacoes_naturalisticas, listar_equipe, buscar_faq.

Nunca devolve CPF, telefone, e-mail, endereço, CID, laudo, medicação, carteirinha, notas de evolução ou dados bancários. Mostra nomes de pacientes: quem tem o link vê esses nomes.

Fase 2 (edições, exigem token separado de escrita e confirmação): registrar interessado, marcar lead atendido, confirmar presença/falta, reagendar/cancelar, responder o responsável pelo WhatsApp, lembrete de guia a vencer.
