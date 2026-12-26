-- FAQ do bot: perguntas que as famílias fizeram e o bot não respondeu (nov-dez/2026).
-- Pedido do dono do projeto em 26/12/2026. Só dados; idempotente.
-- Já existiam e só ganharam palavras-chave: idade atendida, terapias, boleto.

insert into clinic_faq (clinic_id, question, answer, keywords, category, audience, sort_order, active)
select 'c0000000-0000-0000-0000-000000000001', v.question, v.answer, v.keywords, v.category, 'ambos', v.sort_order, true
from (values
  ('Posso visitar a clínica antes de começar?',
   'Pode sim! 💙 A visita é com horário combinado: responda *ATENDENTE* e a nossa equipe marca o dia com você. Estamos na Rua Boaventura da Silva, 1573, Umarizal 📍',
   array['visitar a clinica','conhecer a clinica','conhecer o espaco','agendar uma visita','agendar visita','marcar uma visita','marcar visita','fazer uma visita','agendar para conhecer','posso ir a clinica'],
   'regras', 230),
  ('O que acontece depois da avaliação?',
   'Depois da avaliação, a equipe monta o *Plano Terapêutico* da criança e marca a *devolutiva*, uma conversa para apresentar esse plano à família 💙 Algumas crianças passam antes pela avaliação em ambiente naturalístico, no playground. Para saber em que etapa o seu filho ou a sua filha está, responda *ATENDENTE*.',
   array['depois da avaliacao','apos a avaliacao','fiz a avaliacao','fez a avaliacao','resultado da avaliacao'],
   'regras', 240),
  ('Qual profissional faz a integração sensorial?',
   'A integração sensorial é feita por *terapeuta ocupacional*, dentro da Terapia Ocupacional com Integração Sensorial 🧩 Para saber qual profissional atenderia a criança, responda *ATENDENTE*.',
   array['profissional da integracao sensorial','quem faz a integracao sensorial'],
   'terapias', 250)
) as v(question, answer, keywords, category, sort_order)
where not exists (
  select 1 from clinic_faq f
  where f.clinic_id = 'c0000000-0000-0000-0000-000000000001' and f.question = v.question
);

-- Palavras-chave novas nas entradas que já respondem.
update clinic_faq f
set keywords = array(select distinct k from unnest(f.keywords || v.extra) k), updated_at = now()
from (values
  ('Vocês atendem adolescentes ou adultos?', array['so atendem criancas','atendem so criancas','atende so criancas','qual idade','que idade']),
  ('Que terapias vocês oferecem?', array['quais atendimentos','que atendimentos','atendimentos realizam']),
  ('Quais as formas de pagamento?', array['como funciona o boleto','pagar no boleto'])
) as v(question, extra)
where f.clinic_id = 'c0000000-0000-0000-0000-000000000001' and f.question = v.question
  and not f.keywords @> v.extra;

-- Como o boleto chega (lib/asaas/mensagem-pure.ts).
update clinic_faq
set answer = replace(answer,
      'O PIX e o boleto chegam por aqui e também ficam no portal da família.',
      'O PIX e o boleto chegam por aqui, num link com o valor e o vencimento, e também ficam no portal da família.'),
    updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'Quais as formas de pagamento?';

-- Contradizia a regra "até 17 anos, sem adultos" (decisão de 19/12/2026).
update clinic_faq
set answer = replace(answer, ' Para adultos, é sempre individual.', ''), updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'Psicoterapia infantil pelo convênio é individual ou em grupo?'
  and answer like '%Para adultos, é sempre individual.%';
