# Minuta de cláusulas: contrato particular semestral (para revisão jurídica)

**Rascunho de trabalho, não é parecer jurídico.** Não foi aplicado ao PDF do sistema. Texto em `lib/service-contract-pure.ts` (função `buildClauses`) só deve mudar depois da aprovação do jurídico.

Itens entre **[colchetes]** são decisões da diretoria. Cada cláusula diz **o que o sistema faz hoje**, para o contrato não prometer o que a operação não cumpre. Valores de referência (multa 2% e juros 1% ao mês) são os limites do campo de configuração do Asaas no sistema.

Substituem, no contrato de **plano mensal** (não valem para a Avaliação Neuropsicológica de valor fechado): cláusulas 2ª e 3ª atuais. As demais (4ª a 7ª) permanecem, com os ajustes da seção final.

---

## Cláusula 2ª. Do valor e do pagamento

**2.1.** Pelo pacote contratado ({nome do plano}, com {N} sessões por mês), o CONTRATANTE pagará à CONTRATADA a mensalidade de {valor}, com vencimento todo dia {dia} de cada mês.

**2.2.** O valor do pacote é o mesmo para qualquer terapia escolhida entre as oferecidas pela CONTRATADA.

**2.3.** O pagamento será feito por uma das formas abaixo, a escolhida na assinatura, que poderá ser alterada mediante aviso à recepção:
a) boleto bancário ou PIX, emitidos pela CONTRATADA por meio de plataforma de cobrança e enviados por WhatsApp, e-mail ou link;
b) cobrança automática no cartão de crédito ou por PIX Automático, conforme a Cláusula 2ª-A;
c) cartão na maquininha da CONTRATADA ou PIX/dinheiro direto na recepção, com recibo.

**2.4. Desconto de pontualidade.** [Opção A: Será concedido desconto de {X}% sobre a mensalidade para pagamento realizado até o dia {Y} de cada mês. Passada essa data, vale o valor integral.] [Opção B: sem desconto.] *(Sistema: o desconto é configurável por clínica e por contrato; vale conforme a data real do pagamento.)*

**2.5. Atraso.** Pagamento após o vencimento sofrerá multa de **[2%]** e juros de mora de **[1% ao mês]**, calculados pro rata, além da perda do desconto de pontualidade. *(Sistema: multa e juros vão no boleto; limites do campo: 2% e 1%.)*

**2.6. Avisos de cobrança.** O CONTRATANTE autoriza o envio de avisos de cobrança (emissão, lembrete antes do vencimento e aviso de atraso) por WhatsApp, e-mail e SMS aos contatos informados. *(Sistema: avisos automáticos em D0, D−3 e D+1.)*

**2.7. Inadimplência.** Com **[7]** dias de atraso, a CONTRATADA poderá entrar em contato para regularização e, persistindo o débito por **[15]** dias, **[suspender o agendamento de novas sessões até a regularização]**, sem prejuízo da cobrança dos valores devidos. *(Sistema: com 7 dias de atraso o caso sobe para a fila da supervisão; não há suspensão automática.)*

**2.8. Documento fiscal.** A CONTRATADA emitirá nota fiscal de serviços após a confirmação do pagamento. *(Sistema: emissão ainda é manual e em ambiente de homologação; só prometer isto quando a emissão real estiver ativa e validada com o contador.)*

## Cláusula 2ª-A. Da cobrança automática (opcional)

**2A.1.** Se o CONTRATANTE aceitar, por link enviado pela CONTRATADA, a cobrança automática, autoriza o débito mensal da mensalidade contratada, no dia do vencimento, por **cartão de crédito** ou **PIX Automático**, conforme a opção que escolher na tela segura da plataforma de pagamento.

**2A.2.** O aceite registra data, horário e dispositivo e vale como assinatura eletrônica desta autorização. O link vale por 7 dias; vencido, o CONTRATANTE pode pedir outro.

**2A.3.** Os dados do cartão são digitados somente no ambiente seguro da plataforma de pagamento e **não ficam armazenados** pela CONTRATADA.

**2A.4.** O CONTRATANTE pode cancelar a cobrança automática a qualquer tempo, pelo mesmo link ou por aviso à recepção. **O cancelamento da cobrança automática não cancela o contrato**: a mensalidade passa a ser paga por boleto ou PIX, nos mesmos vencimentos.

**2A.5.** Em caso de falha no débito (limite, cartão vencido ou saldo insuficiente), a CONTRATADA enviará boleto ou PIX da mesma competência, sujeito ao disposto na cláusula 2.5.

**2A.6.** [Cartão de crédito: a CONTRATADA arca com a taxa da operadora, sem repasse ao CONTRATANTE.] *(Decisão registrada pelo dono: a clínica paga a taxa do cartão.)*

## Cláusula 2ª-B. Do saldo de sessões

Escolher **uma** opção. O sistema hoje **acumula** o saldo (sessões compradas menos realizadas) e só avisa quando está baixo.

**[Opção A: acumula durante a vigência.]** As sessões contratadas e não utilizadas em um mês ficam como saldo e podem ser usadas até o último dia da vigência do contrato. Ao fim da vigência, o saldo **[expira] / [é transferido para a renovação, se ocorrer em até 30 dias]**.

**[Opção B: não acumula.]** Sessões não utilizadas no mês não se acumulam para o mês seguinte. *(Exige mudar o sistema: hoje ele acumula. Não recomendado sem ajuste no código.)*

**2B.2.** A avaliação inicial conta como 1 sessão e cada bloco de Treino ABA conta como 3 sessões.

**2B.3.** Falta sem aviso prévio **[de 24 horas]** poderá ser considerada como sessão realizada para fins de saldo e cobrança, salvo acordo diferente com a coordenação. *(Mantém a cláusula 4ª atual, agora com prazo objetivo.)*

## Cláusula 3ª. Da vigência e da renovação

**3.1.** O contrato vale por **6 (seis) meses**, de {início} a {fim}.

**3.2. Renovação.** [Opção A, expressa: ao fim do prazo, o contrato só prossegue mediante novo contrato ou aditivo assinado, com a tabela de valores vigente na data.] [Opção B, automática: ao fim do prazo, renova-se por igual período, salvo aviso contrário com {30} dias de antecedência.] *(Sistema: **não** renova sozinho; a lista de Contratos avisa 30 dias antes. Opção A é a que combina com a operação atual.)*

**3.3. Reajuste.** O valor da mensalidade fica fixo durante o semestre. Na renovação, vale a tabela vigente.

## Cláusula 3ª-A. Da rescisão antecipada

Escolher **uma** opção. Atenção ao Código de Defesa do Consumidor (CDC): multa desproporcional pode ser declarada abusiva.

**[Opção A, sem multa.]** O CONTRATANTE pode encerrar o contrato antes do fim do semestre mediante aviso escrito com **[30]** dias de antecedência, sendo devidos os valores das sessões já realizadas e das mensalidades até o fim do aviso.

**[Opção B, com multa moderada.]** Idem à opção A, acrescida de multa compensatória de **[X]%** do valor das mensalidades restantes, limitada a **[uma mensalidade]**, **dispensada** em caso de mudança de cidade, problema de saúde comprovado ou impossibilidade de frequência atestada por profissional.

**3A.2.** A CONTRATADA pode rescindir por inadimplência persistente (cláusula 2.7) ou descumprimento de obrigação, com aviso por escrito.

**3A.3.** Encerrado o contrato, o saldo de sessões já pago e não utilizado **[é devolvido proporcionalmente] / [pode ser usado em até {60} dias]**. *(Decisão da diretoria; hoje o sistema não calcula devolução.)*

## Cláusula 1ª-A. Da qualificação e dos dados do responsável financeiro

**1A.1.** O CONTRATANTE, responsável financeiro, declara serem verdadeiros os dados informados (nome, CPF, RG, parentesco com o paciente, telefone, e-mail e endereço) e se compromete a comunicar à CONTRATADA qualquer alteração.

**1A.2.** O CONTRATANTE assume a responsabilidade financeira pelo contrato, ainda que não seja o paciente.

**1A.3.** Os dados do CONTRATANTE serão tratados para a cobrança, a emissão de documentos fiscais e a comunicação sobre o contrato, nos termos da cláusula 6ª (LGPD). *(Sistema: dados lidos do cadastro; campo faltante sai em branco no PDF.)*

---

## Ajustes nas cláusulas que permanecem
- **4ª (faltas):** remeter à 2B.3 para não ficar duas regras.
- **7ª (foro):** o PDF usa a cidade da clínica; confirmar que a cidade está preenchida no cadastro da clínica (se vazia, sai linha em branco).
- **Assinatura:** prever espaço para o aceite eletrônico da cobrança automática (2A.2) e para as duas vias.

## Decisões que a diretoria precisa tomar (checklist)
1. Desconto de pontualidade: percentual e dia limite (ou nenhum).
2. Multa e juros de atraso: manter 2% e 1% ao mês?
3. Suspensão por inadimplência: prazo e se existe.
4. Saldo de sessões: acumula até o fim do semestre? O que acontece com o saldo ao fim?
5. Renovação: expressa (recomendada) ou automática.
6. Rescisão: sem multa ou com multa moderada; hipóteses de dispensa.
7. Devolução de saldo na rescisão.
8. Nota fiscal: só prometer quando a emissão real estiver ativa.

## Depois da aprovação
- Atualizar `buildClauses` e os testes de `tests/service-contract-pure.test.ts`.
- Preencher no sistema o padrão da clínica em Gestor > Configurações > Mensalidade particular (hoje vazio), para o contrato e o boleto concederem o mesmo desconto que o texto promete.
- Se a opção for "não acumula" (2B, opção B), alterar também o saldo de sessões, que hoje acumula.
