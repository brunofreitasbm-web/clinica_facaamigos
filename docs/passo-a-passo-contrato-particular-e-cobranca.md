# Contrato particular de 6 meses: análise e passo a passo do operador

Vale para **Supervisão > Particular** e **Supervisão > Contratos**. Valores e regras conferidos no sistema em 18/12/2026.

## Parte 1. Análise do contrato semestral

### O que o sistema faz hoje
- Todo contrato **particular** nasce com vigência de **6 meses** (início + 6 meses − 1 dia). Decisão de 17/12/2026, qualquer que seja a forma de cobrança.
- Faltando 30 dias, a lista de Contratos mostra "Semestre vence em X dias: renovar". Depois do fim, "Semestre venceu há X dias: renovar". **Não existe botão de renovar**: renovar é criar um novo contrato.
- Planos (valor global, igual para qualquer terapia): Encontro R$ 312,50 (1 sessão) · Primeiro Passo R$ 1.190 (4) · Laço R$ 2.300 (8) · Vínculo R$ 3.300 (12) · Turma R$ 4.250 (16) · Abraço R$ 5.130 (20) · Voo Livre R$ 6.000 (24) · Avaliação Neuropsicológica R$ 2.500 (valor fechado, sem mensalidade).
- O PDF do contrato traz o **contratante como responsável financeiro**: nome, CPF, RG, parentesco, telefone, e-mail e endereço. Dado que falta no cadastro sai como linha em branco para preencher à mão.

### Contradições entre o PDF do contrato e o sistema (precisam de decisão da diretoria)
| # | O que o PDF diz | O que o sistema faz | Risco |
|---|---|---|---|
| 1 | Cláusula 3ª: vigência **por prazo indeterminado**, encerrável a qualquer momento com aviso prévio, **sem multa** | Contrato de **6 meses** com renovação | A família assina uma coisa e a clínica opera outra. Quem sair no mês 2 pode alegar que o contrato permite. |
| 2 | Cláusula 2ª: sessões não usadas **não acumulam** | O sistema **acumula saldo** de sessões (créditos do pacote menos sessões realizadas) | Se a família reclamar do saldo, o contrato a contradiz. |
| 3 | Não diz a **forma de pagamento** | Existem 4: boleto/PIX, cartão recorrente por link, cartão na maquininha, PIX/dinheiro direto | Falta cláusula sobre como e quando se paga. |
| 4 | Não cita **multa e juros** | O boleto sai com multa e juros configurados (padrão 2% e 1% ao mês) | Cobrar encargo que o contrato não prevê é frágil. |
| 5 | Não cita o **desconto de pontualidade** | O boleto concede % de desconto até um dia do mês | O desconto some do papel e vira "favor". |
| 6 | Não autoriza a **cobrança automática** | O pagamento automático tem aceite próprio, por link | O aceite cobre o débito recorrente, mas o contrato deveria remeter a ele. |
| 7 | Vencimento vem de `payment_day` | A fatura usa `invoice_day` | Hoje são iguais (o contrato grava os dois). Se um for editado à mão, o PDF mostra um dia e o boleto outro. |

**Recomendação:** pedir ao jurídico uma versão do contrato com: prazo de 6 meses e renovação; rescisão antecipada (multa ou não); forma de pagamento; multa, juros e desconto; saldo de sessões; remissão ao aceite de pagamento automático. Não alterei o texto do contrato por ser matéria jurídica.

### Pendências de configuração que travam o fluxo
- **Gestor > Configurações > Mensalidade particular está vazio** (sem vencimento e desconto padrão). Sem isso, contratos novos não recebem a regra de desconto da clínica.
- Interruptor **"Oferecer pagamento automático por link"** (Particular > Cobrança) vem desligado.
- Conta bancária do Asaas consta como pendente: confirmar o repasse com o Asaas.

## Parte 2. Passo a passo do operador

### Passo 0. Uma vez só (gestor/supervisão)
1. Gestor > Configurações > **Mensalidade particular**: informar o dia de vencimento padrão e o desconto de pontualidade.
2. Particular > aba **Cobrança**: conferir "Conectado à conta … (produção)". Ligar **Oferecer pagamento automático por link** se a clínica for usar.

### Passo 1. Antes de qualquer cobrança: dados do responsável financeiro
1. Abra o cadastro do paciente e confira o responsável marcado como **financeiro**.
2. Obrigatório para cobrar: **CPF**. Recomendado: telefone (aviso por WhatsApp), e-mail, RG e endereço (saem no contrato).
3. Sem CPF, o sistema avisa "Falta o CPF do responsável financeiro de X. Complete o cadastro do paciente." Resolva e tente de novo.

### Passo 2. Criar o contrato e escolher a forma de pagamento
1. **Supervisão > Particular**, card do paciente (os sem pacote aparecem primeiro).
2. Escolha o **pacote** e o dia de vencimento. O contrato nasce com 6 meses.
3. Em **Como paga**, escolha:
   - **Boleto ou PIX (Asaas)**: padrão. Vai para o Passo 3.
   - **Cartão recorrente por link**: vai para o Passo 4.
   - **Cartão na maquininha** ou **PIX ou dinheiro direto**: não geram boleto; vai para o Passo 5.

### Passo 3. Emitir boleto ou PIX
1. A fatura do mês é criada sozinha no **dia 1, às 6h**. Para criar antes ou para contrato avulso: **Supervisão > Contratos > Gerar Fatura do Mês**.
2. O boleto sai **sozinho** quando faltam até 10 dias para o vencimento (roda a cada 15 minutos). Para adiantar: em Contratos, na fatura, **Gerar boleto**.
3. O botão vira **Abrir boleto** e **Copiar PIX**. O mesmo link tem boleto e PIX.
4. A família recebe o link por **WhatsApp** quando o boleto sai, lembrete 3 dias antes e aviso 1 dia depois do vencimento. Com 7 dias de atraso, o caso aparece na fila da supervisão.
5. Para reenviar: na aba **Pendências**, bloco **Cobrar hoje**, toque em **Reenviar link**.
6. O pagamento dá **baixa sozinho** (webhook). Não precisa fazer nada.

### Passo 4. Cobrança automática (cartão ou PIX Automático)
1. Forma "Cartão recorrente por link" escolhida e interruptor ligado em Cobrança.
2. No card, toque em **Pedir pagamento automático**. O link vai por e-mail, se houver. Sem e-mail, toque em **Copiar link** e envie no WhatsApp. Vale **7 dias**.
3. A família abre o link, confere valor e dia, toca em **Aceitar** e escolhe **cartão ou PIX Automático** na tela segura do Asaas.
4. O card passa a mostrar **Pagamento automático ativo**. Dali em diante cada mês é cobrado sozinho e a baixa é automática.
5. Link vencido: **Gerar novo link** (cancela o anterior). A família pode cancelar pelo mesmo link; a mensalidade volta a precisar de outra forma.
6. Enquanto a família não aceita, a mensalidade sai como boleto normal. Nada fica sem cobrança.

### Passo 5. Quem paga na clínica (maquininha ou direto)
1. Não há boleto. No card aparece a fatura aberta com **Confirmar recebimento**.
2. Informe a **data real** do pagamento: ela decide se vale o desconto de pontualidade.

### Passo 6. Emitir o contrato (depois da cobrança configurada)
1. No card do paciente, toque em **Emitir contrato** (abre o PDF com o timbre da clínica).
2. Confira o bloco **CONTRATANTE (RESPONSÁVEL FINANCEIRO)**. Linhas em branco: complete à mão na assinatura ou volte ao Passo 1.
3. Imprima, colete a assinatura e arquive no prontuário.
4. Pela análise acima, **só entregue o PDF depois de a diretoria aprovar o texto** da cláusula 3ª.

### Passo 7. Acompanhar e renovar
- **Contratos**: tag "Semestre vence em X dias: renovar" a partir de 30 dias do fim. Renove criando novo contrato (Passo 2) e emitindo o PDF de novo.
- **Particular > Recebimentos**: recebido no mês, atraso e prazo médio.
- **Consulta ou avaliação sem pacote**: botão **Cobrar avulso** (valor e motivo; vence em 3 dias e avisa por WhatsApp).

### Quando algo trava
| Mensagem | O que fazer |
|---|---|
| "Falta o CPF do responsável financeiro…" | Completar o cadastro (Passo 1) e gerar de novo. |
| "A cobrança deste mês ainda não foi gerada pelo Asaas" | Normal em assinatura: o Asaas cria perto do vencimento. O sistema tenta sozinho. |
| "Modelo de mensagem de cobrança ainda não aprovado no WhatsApp" | Falta a variável do modelo na Vercel. Avisar a gestão. O boleto existe; envie o link manualmente. |
| "O pagamento automático ainda não foi ligado" | Ligar o interruptor em Particular > Cobrança. |
| "Falta o telefone do responsável…" | Completar o telefone. O link também pode ser copiado e enviado à mão. |
