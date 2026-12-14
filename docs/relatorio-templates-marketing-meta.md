# Relatório: templates de WhatsApp classificados como MARKETING na Meta (via Twilio)

Fonte: Content API da Twilio consultada em 14/12/2026 (somente leitura) + código do repositório.
Conta compartilhada: clínica (`fa_clinica_*`), Playground/Circuito (`fa_visita_*`, `fa_oferta_*`, `fa_lc_*`...) e Meeting (`fa_meeting_*`).

## 1. Resumo

| Situação | Qtde |
|---|---|
| Templates na conta | 74 |
| MARKETING aprovados | **37** |
| MARKETING reprovados | 3 (todos `prioridade`, já refeitos) |
| UTILITY aprovados | 25 |
| UTILITY reprovados | 3 |
| Sem envio à Meta (menus/listas de sessão) | 6 |

Dos 37 aprovados: **29 do Playground/Circuito**, **4 da clínica**, **3 do Meeting**, 1 sem nome.

**Achado principal:** quase todos foram criados com `allow_category_change: true`. A Meta reclassificou para MARKETING mensagens que nós tratamos como operacionais. Só `fa_clinica_abertura_contato_v1` tem a categoria travada (`false`) e mesmo assim saiu MARKETING.

## 2. Marketing da clínica (4)

| Template | Uso | Observação |
|---|---|---|
| `fa_clinica_convite_portal_v1` | Convite ao Portal da Família + cupom (cron 1 por vez, 09h–18h) | Marketing de verdade. Tem "responda PARAR". |
| `fa_clinica_prioridade_v3_a` | Aviso de prioridade na agenda para famílias do Playground (botão "Garantir prioridade") | Aprovado após 3 reprovações (variável no início/fim; link direto de WhatsApp no botão). |
| `fa_clinica_prioridade_v2_b` | Variante B do mesmo aviso | Aprovado. Útil para teste A/B. |
| `fa_clinica_abertura_contato_v1` | Abre a janela de 24h com a família ("pode responder?") | **Problema:** é usado para contato operacional (guias, documentos) e está cobrando como marketing. O `contexto-templates-twilio.md` diz UTILITY; está desatualizado. |

## 3. Marketing do Playground/Circuito (29)

- **Ofertas (7):** `fa_oferta_winback_v2`, `_cross_atividade_v2`, `_vip_v2`, `_porto_seguro`, `_day_use`, `_degrau_2h` (botões "Quero saber mais"/"Agora não").
- **Ciclo de vida `fa_lc_*` (9):** winback, aniversário, vip, cross_irmão, cross_atividade, upsell_pacote, prêmio_fidelidade, nps_promotor, relatório_cupom, expiração.
- **Operacionais que viraram marketing (indesejável):**
  - `fa_renovacao_fim_plano` (v1, v2, v3), `fa_visita_excedente` (v1, v2), `fa_visita_boas_vindas`
  - `fa_relatorio_sessao_v2/v3`, `fa_relatorio_sessao_pdf_v2` ("Olhar FaçaAmigos")
  - `fa_visita_fidelidade_v2`, `fa_mapeamento_followup`
- **Consentimento:** `fa_optin_marketing`, `fa_pedido_autorizacao` (v1).

Para várias delas já existe versão nova aprovada como UTILITY (`fa_renovacao_fim_plano_v4`, `fa_relatorio_sessao_v4`, `fa_relatorio_sessao_pdf_v3`, `fa_visita_boas_vindas_v2`, `fa_pedido_autorizacao_v3`). **Conferir se o código do Playground já aponta para as v UTILITY** e aposentar as antigas.

## 4. Meeting (3)

`fa_meeting_familias_v1`, `fa_meeting_terapeutas_v1`, `fa_meeting_gestores_v1`: prospecção fria pós-evento. Marketing legítimo. O de gestores é da FA Tech (outro negócio) na mesma conta.

## 5. Custo observado (Twilio, conta inteira)

| Mês | Mensagens WhatsApp enviadas | Janela gratuita | Valor Twilio/Meta |
|---|---|---|---|
| Nov/2026 | 1.743 | 1.066 | US$ 20,48 |
| Dez/2026 (até 14) | 1.013 | 660 | US$ 2,40 (353 UTILITY) |

Limitação: a Twilio **não separa** linhas de marketing nos registros de uso desta conta, então não dá para atribuir o gasto por template. Para isso é preciso cruzar com o histórico do sistema (mensagens enviadas por template) ou ver o relatório de faturamento da Meta/WhatsApp Manager. Tarifa de marketing no Brasil é a mais cara das categorias (várias vezes a de utility); confirmar valor atual no WhatsApp Manager.

## 6. Riscos

1. **Qualidade do número:** bloqueios/denúncias derrubam a nota. Marketing para quem não pediu é o maior risco. O convite do portal já respeita PARAR, 1 por telefone e pausa com 3 falhas.
2. **Reclassificação:** `allow_category_change: true` deixa a Meta reclassificar e cobrar mais sem aviso. Os scripts novos já usam `false`.
3. **Texto operacional com cara de promoção:** palavras como "cupom", "prioridade", "oferta" empurram para marketing. Guia/documento/autorização devem ficar sem apelo comercial.
4. **Dois negócios na mesma conta/número:** mensagem de prospecção da FA Tech divide a reputação com a clínica.
5. **Corpo desatualizado em docs:** `contexto-templates-twilio.md` (seção 4) lista `convite_portal` como único marketing.

## 7. Plano sugerido

**Agora**
- Trocar o uso de `fa_clinica_abertura_contato_v1` por versão UTILITY (texto sem tom comercial, categoria travada) ou aceitar o custo conscientemente.
- Confirmar no código do Playground que renovação, relatório, boas-vindas e pedido de autorização usam as versões UTILITY e aposentar as MARKETING duplicadas.
- Ajustar `contexto-templates-twilio.md` com as categorias reais.

**Próximas semanas**
- Medir por template: enviados, entregues, respostas ("Quero saber mais"), PARAR/bloqueios. Hoje isso não está consolidado; vale uma visão no painel do gestor.
- Teste A/B entre `prioridade_v3_a` e `prioridade_v2_b` com o teto diário atual.
- Definir orçamento mensal de marketing e teto de envios por dia/família (ex.: 1 marketing a cada 14 dias por telefone).

**Estrutural**
- Separar número/remetente de marketing (Playground/Meeting) do número operacional da clínica.
- Decidir sobre a migração para a Cloud API direta (`docs/migracao-whatsapp-cloud-api.md`): ela não reduz o custo de marketing, só muda quem cobra.
- Manter opt-in registrado (`whatsapp_opt_outs` + `fa_optin_marketing`) como pré-requisito de qualquer campanha.

## 8. O que não foi verificado

- Volume enviado por template (a API de mensagens da Twilio não traz o ContentSid; precisa do banco do sistema).
- Nota de qualidade e limite de mensagens do número no WhatsApp Manager.
- Tarifa vigente por categoria (conferir no WhatsApp Manager).

## 9. Verificação de uso real (14/11 a 14/12/2026)

O código do Playground (PDV) não está neste repositório, então a checagem foi pelo texto das 2.155 mensagens de WhatsApp enviadas, comparado com o corpo de cada template.

| Enviadas | Categoria | Template |
|---|---|---|
| 271 | UTILITY | `fa_nps_pos_visita` |
| 179 | UTILITY | `fa_relatorio_sessao_pdf_v3` |
| **115** | **MARKETING** | `fa_renovacao_fim_plano_v2` (ou v1, texto idêntico) |
| 68 | UTILITY | `fa_clinica_nps_retro_v1` |
| 28 | UTILITY | `fa_clinica_avaliacao_confirmada_v3` |
| 14 | UTILITY | `fa_clinica_plano_autorizado_v1` |
| 6 | UTILITY | `fa_visita_renovacao_ok` |
| **5** | **MARKETING** | `fa_clinica_abertura_contato_v1` |

- Relatório de sessão e NPS já usam a versão UTILITY.
- **Renovação ainda usa a versão MARKETING** (existe `fa_renovacao_fim_plano_v4` UTILITY aprovada). É o maior gasto evitável.
- Abertura de contato da clínica: só 5 envios, custo baixo.
- Não apareceu nenhum envio de ofertas, `fa_lc_*`, convite do portal, prioridade ou Meeting no período, mas 289 envios têm corpo vazio na Twilio (botões/lista) e não dá para classificar.
