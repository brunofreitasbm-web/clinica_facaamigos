-- Plano que a clínica não atende: em vez de empurrar particular/reembolso, o bot convida
-- a família para uma conversa de orientação gratuita na clínica (resposta "QUERO" -> recepção).
-- Sem citar liminar. Reembolso só é explicado quando a família pergunta (FAQ 13).
-- Atualiza os 3 textos que o bot envia direto, sem IA (lib/faq-rules-pure.ts › matchFaqRule).
-- {{convenios}} é expandido pelo código (expandFaqTokens), já em produção.

update clinic_faq
set answer = E'Hoje não atendemos esse plano diretamente, mas existem possibilidades que podemos avaliar com você. 💙\n\nNão deixe o atendimento do seu filho ou da sua filha esperando: venha para uma *conversa de orientação gratuita* com a nossa equipe, aqui na clínica, e saiba mais.\n\nPara marcar, responda *QUERO*.',
    updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'O meu plano não é atendido. O que eu faço?';

update clinic_faq
set answer = E'Trabalhamos com convênios parceiros e também no particular. Atendemos *{{convenios}}*; estamos atuando para credenciar outros planos.\n\nSe o seu plano não está na lista, existem possibilidades que podemos avaliar com você: venha para uma *conversa de orientação gratuita* com a nossa equipe, aqui na clínica. Para marcar, responda *QUERO*. 💛',
    keywords = array_remove(keywords, 'reembolso'),
    updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'Vocês atendem quais plano de saúde?';

update clinic_faq
set answer = E'Para os planos que não atendemos diretamente, entregamos a *nota fiscal* e o *relatório* dos atendimentos, e você dá entrada no pedido de reembolso junto à operadora, conforme os trâmites de cada plano. O prazo e o percentual reembolsado dependem do seu plano. 🧾\n\nPara entender o melhor caminho no seu caso, venha para uma *conversa de orientação gratuita* com a nossa equipe, aqui na clínica. Responda *QUERO* para marcar. 💛',
    keywords = (select array_agg(distinct k) from unnest(keywords || array['reembolso']) k),
    updated_at = now()
where clinic_id = 'c0000000-0000-0000-0000-000000000001'
  and question = 'Como funciona o reembolso do plano de saúde?';
