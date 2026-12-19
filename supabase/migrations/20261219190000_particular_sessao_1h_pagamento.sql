-- Regra do dono do projeto (19/12/2026):
--   * Particular: toda sessão dura 1 hora (60 min), em qualquer terapia.
--   * Convênio: segue a duração do tipo de atendimento (40 min; Psicoterapia/Psicologia 30 min).
--   * Treino ABA continua bloco de 3 × 40 min.
-- E o bot passa a informar as formas de pagamento do particular que o sistema já
-- emite: PIX, boleto, cartão de crédito em até 3x sem juros (maquininha) e dinheiro.

-- 1) Duração na tabela de preços do convênio "Particular" (linhas vigentes por terapia).
update public.insurer_price_tables p
   set duration_minutes = 60
  from public.insurers i
 where i.id = p.insurer_id
   and lower(trim(i.name)) = 'particular'
   and p.duration_minutes is not null
   and (p.valid_to is null or p.valid_to >= current_date);

-- 2) FAQ do bot: duração da sessão.
update public.clinic_faq
   set answer = 'Depende de como é o atendimento 🕐' || E'\n\n' ||
                '• *Particular:* todas as sessões duram *1 hora* (60 minutos), em qualquer terapia.' || E'\n' ||
                '• *Convênio (plano de saúde):* as sessões duram *40 minutos*; Psicoterapia e Psicologia, 30 minutos.' || E'\n\n' ||
                'O Treino ABA acontece em bloco de 3 sessões seguidas de 40 minutos (2 horas no total).',
       keywords = (select array_agg(distinct k) from unnest(keywords || array['1 hora','uma hora','60 minutos','40 minutos','particular','convenio']) k)
 where question = 'Quanto tempo dura cada sessão?';

-- 3) FAQ do bot: sessão avulsa particular agora é de 1 hora.
update public.clinic_faq
   set answer = replace(answer, '(plano *Encontro*), de 40 minutos,', '(plano *Encontro*), de 1 hora,')
 where question = 'Posso pagar por sessão avulsa?';

-- 4) FAQ do bot: planos mensais com as formas de pagamento.
update public.clinic_faq
   set answer = replace(answer, 'Parcelamos em até 3x no cartão. ✨',
                'Cada sessão particular dura 1 hora. Formas de pagamento: PIX, boleto, cartão de crédito em até *3x sem juros* ou dinheiro na recepção. ✨')
 where question = 'Como funcionam os planos mensais?';

-- 5) FAQ nova: formas de pagamento (particular).
insert into public.clinic_faq (clinic_id, question, answer, keywords, category, audience, sort_order, active)
select c.id,
       'Quais as formas de pagamento?',
       'No particular, você pode pagar por *PIX*, *boleto*, *cartão de crédito em até 3x sem juros* (na maquininha da clínica) ou *dinheiro* na recepção. 💳' || E'\n\n' ||
       'O PIX e o boleto chegam por aqui e também ficam no portal da família. Emitimos recibo a cada pagamento.',
       array['forma de pagamento','formas de pagamento','pix','boleto','cartao','cartão','credito','crédito','parcelar','parcelamento','3x','sem juros','dinheiro','maquininha'],
       'valores', 'ambos', 21, true
  from public.clinics c
 where exists (select 1 from public.clinic_faq f where f.clinic_id = c.id and f.question = 'Como funcionam os planos mensais?')
   and not exists (select 1 from public.clinic_faq f where f.clinic_id = c.id and f.question = 'Quais as formas de pagamento?');
