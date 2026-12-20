-- Base de conhecimento do bot: 8 perguntas que se repetiam no WhatsApp sem
-- resposta pronta (leitura de ~3.900 mensagens de famílias, 09/09 a 19/12/2026).
-- Textos aprovados pelo dono do projeto em 19/12/2026.
-- Idempotente: só insere a pergunta que ainda não existe.

insert into clinic_faq (clinic_id, question, answer, keywords, category, audience, sort_order, active)
select 'c0000000-0000-0000-0000-000000000001', v.question, v.answer, v.keywords, v.category, 'ambos', v.sort_order, true
from (values
  ('Quais terapias vocês atendem pelo IASEP?',
   'Pelo *IASEP* atendemos todas as nossas terapias 💙, como ABA, Fonoaudiologia, Terapia Ocupacional com Integração Sensorial, Psicologia e Psicomotricidade. Para começar, a clínica pede a autorização ao plano com o laudo ou pedido médico, a carteirinha e o documento da criança.',
   array['terapias pelo iasep','terapia pelo iasep','iasep cobre','cobertura iasep','iasb','iasep'], 'convenios', 150),
  ('Vocês fazem avaliação neuropsicológica?',
   'Fazemos sim, pelo *IASEP* e no *particular* 🧠. Ela inclui entrevista com a família, sessões de testagem (atenção, memória, linguagem e funções executivas), conversa com a escola quando necessário, *laudo completo* e devolutiva com orientações. O número de encontros respeita o tempo de cada criança. No particular, o valor é fechado: *R$ 2.500,00*, no cartão em até *3x sem juros*, no *Pix* ou no *boleto* 💳',
   array['neuropsicologica','neuropsicológica','neuropsicologo','neuropsicólogo','testagem','valor da neuropsicologica'], 'terapias', 160),
  ('Vocês atendem adolescentes ou adultos?',
   'Atendemos crianças e adolescentes até *17 anos* 💙. No momento não atendemos adultos.',
   array['adolescente','adolescentes','adulto','adultos','somente criancas','so criancas','faixa etaria','idade'], 'regras', 170),
  ('A clínica fica no shopping?',
   'A clínica fica na Rua Boaventura da Silva, 1573, Umarizal 📍. Os playgrounds do *Parque Shopping* e do *Bosque Grão-Pará* fazem parte do ecossistema FaçaAmigos e podem ser usados na *avaliação em ambiente naturalístico*, uma etapa do nosso método.',
   array['shopping','parque shopping','grao para','grão-pará','bosque','playground'], 'local', 180),
  ('O que acontece depois das visitas no Playground?',
   'Depois das visitas, a equipe junta o que observou com a avaliação inicial e marca a *devolutiva* com a família, onde apresenta o *Plano Terapêutico* da criança. A supervisão chama vocês por aqui para combinar o dia 💙',
   array['depois do playground','depois das visitas','proxima etapa','próxima etapa','devolutiva','cinco sessoes'], 'regras', 190),
  ('Vocês têm médico (psiquiatra, neuropediatra)?',
   'Não temos médicos na equipe. Nosso time é de terapeutas. O laudo e o acompanhamento médico ficam com o neuropediatra ou psiquiatra da família, e nós trabalhamos junto com ele 💙',
   array['medico','médico','psiquiatra','neuropediatra','pediatra','neurologista'], 'terapias', 200),
  ('Dá para marcar várias terapias no mesmo dia?',
   'Sempre que a agenda permite, sim 😊 Para quem mora longe, tentamos juntar as terapias no mesmo dia. Isso é combinado depois da avaliação, na montagem dos horários.',
   array['mesmo dia','varias terapias','várias terapias','moro longe','moramos longe','uma vez na semana'], 'regras', 210),
  ('Laudo feito em consulta particular serve para o convênio?',
   'Serve sim 📋 O que vale é o laudo ou pedido médico com CID, de consulta pelo plano ou particular.',
   array['laudo particular','laudo do particular','consulta particular','pedido medico particular'], 'convenios', 220)
) as v(question, answer, keywords, category, sort_order)
where not exists (
  select 1 from clinic_faq f
  where f.clinic_id = 'c0000000-0000-0000-0000-000000000001' and f.question = v.question
);

-- O valor da avaliação neuropsicológica passa a ser dito pelo bot (decisão de 19/12/2026).
update clinic_faq
set answer = replace(answer,
      'A avaliação neuropsicológica tem valor fechado, fora dos planos: a equipe informa.',
      'A avaliação neuropsicológica tem valor fechado, fora dos planos: R$ 2.500,00.'),
    updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'Como funcionam os planos mensais?'
  and answer like '%a equipe informa.%';
