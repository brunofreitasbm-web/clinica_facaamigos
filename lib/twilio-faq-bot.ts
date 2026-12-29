/**
 * Agente conversacional de FAQ do WhatsApp (Gemini).
 *
 * Substitui os dois passos finais que existiam soltos em lib/twilio.ts: o
 * matcher de palavra-chave `isHealthPlanInquiry` (largo demais — casava com
 * "quais"/"atende" e engolia "vocês atendem que idade?") e uma chamada ao
 * Gemini com prompt fixo no código e SEM histórico, ou seja, sem memória de
 * conversa.
 *
 * Diferenças relevantes:
 * - o conhecimento vem de `clinic_faq` (editável na aba Chatbot de
 *   /recepcao/atendimento, restrita a supervisor/gestor), somado aos
 *   convênios e tipos de atendimento reais do banco;
 * - as últimas mensagens da thread vão como `conversationHistory`, então a
 *   pessoa pode perguntar "e o Amazônia cobre fono?" logo depois de "quais
 *   planos vocês atendem?";
 * - o modelo devolve JSON com a decisão de ESCALAR junto da resposta. Quando
 *   a informação não está na base, o assunto é clínico ou pedem um humano, a
 *   conversa vira `status='pending'` com `is_bot_active=false` — o gate de
 *   takeover em lib/twilio.ts cala o bot a partir daí, até a recepção assumir
 *   ou religar o bot pelo toggle da Central.
 *
 * Currículo/vaga de EMPREGO (não confundir com vaga na agenda — a
 * desambiguação está em lib/job-inquiry-pure.ts) é o único assunto com saída
 * própria: o bot manda a mensagem do formulário "Faça parte do nosso time" do
 * site e ENCERRA a conversa na Central (`status='closed'`) sem escalar — não é
 * caso de recepção. O bot segue ligado: o menu continua acessível por VOLTAR/MENU.
 *
 * A regra "nunca invente" é o ponto mais importante do prompt: perguntas sem
 * resposta na base (endereço, horário etc., enquanto o gestor não preencher)
 * viram atendimento humano em vez de alucinação. Valor particular é exceção
 * deliberada — vem da tabela de preços do convênio "Particular"
 * (`insurer_price_tables`) e PODE ser informado direto pelo bot; valor de
 * convênio nunca é exposto (não entra na base de conhecimento).
 */

import { PARTICULAR_PAYMENT_METHODS_TEXT, SESSION_DURATION_RULE_TEXT } from "@/lib/particular-terms-pure";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { CLINIC_NAME } from "@/lib/clinic-identity";
import { stripDiminutives, PERSONA_BLOCK } from "@/lib/bot-persona-pure";
import { loadGuardianAddressBlock } from "@/lib/guardian-address";
import { formatBusinessHours } from "@/lib/business-hours-pure";
import { hasExplicitJobSignal, hasStrongJobSignal, JOB_AMBIGUOUS_REPLY, JOB_INQUIRY_REPLY } from "@/lib/job-inquiry-pure";
import { generateChatResponse, isChatAiConfigured } from "@/lib/chat-llm";
import { expandFaqTokens, isPlaceholderAnswer, matchFaqRule, matchFixedFactRule, type FaqRuleData } from "@/lib/faq-rules-pure";
import { stripDiacritics } from "@/lib/text-normalize";
import { faqHistoryReply, plainTextReply } from "@/lib/ai-history-pure";
import { CONSULTIVE_SALES_RULE, ESCALATION_PARTICULAR_SUPERVISOR } from "@/lib/consultive-sales-pure";

/** Quantas mensagens da thread vão como contexto (~6 turnos). */
const HISTORY_LIMIT = 12;

/** Teto de respostas automáticas por conversa por dia, usado se
 * `chatbot_settings.daily_reply_limit` não estiver configurado. Um número
 * desconhecido dispara o Gemini a cada mensagem; sem isso, um loop ou um
 * contato abusivo viraria custo direto de API. */
const DEFAULT_DAILY_REPLY_LIMIT = 20;

const KNOWLEDGE_TTL_MS = 5 * 60 * 1000;
const SETTINGS_TTL_MS = 5 * 60 * 1000;

/** O atendimento particular é cadastrado como um convênio sem guia; é a
 * tabela de preços DELE que o bot pode divulgar. */
const PARTICULAR_INSURER_NAME = "particular";

type ChatbotSettings = {
  botEnabled: boolean;
  dailyReplyLimit: number;
  greetingFallback: string | null;
  /** Texto curto que o gestor mantém sobre a agenda ("em montagem, previsão
   * novembro", "vagas para fono à tarde") — entra no prompt como a seção
   * SITUAÇÃO ATUAL DA AGENDA. Sem isso o bot prometia "responda AGENDAR"
   * enquanto a recepção dizia "ainda estamos montando a agenda". */
  agendaStatusNote: string | null;
  /** URL pública da arte de valores particulares (JPEG/PNG) enviada no submenu
   * Particular. Sem valor, vale `DEFAULT_PARTICULAR_PRICES_IMAGE_PATH` do app. */
  particularPricesImageUrl: string | null;
  /** Content SIDs (HX...) do menu interativo, gravados pelo botão em Chatbot > Configurações.
   * Nulo = o menu sai em texto numerado (ou usa a variável de ambiente equivalente). */
  menuContentSids: {
    welcomeMenu: string | null;
    particularMenu: string | null;
    navBack: string | null;
    particularActions: string | null;
  };
};

type SettingsCacheEntry = { settings: ChatbotSettings; expiresAt: number };
const settingsCache = new Map<string, SettingsCacheEntry>();

/**
 * Configurações editáveis em /recepcao/atendimento (aba Chatbot, só
 * Supervisão/Gestão) — `chatbot_settings` tem uma linha por clínica, criada
 * pela migration 20260909200000. Em cache (mesmo TTL do conhecimento de FAQ)
 * porque é lida a cada mensagem recebida no webhook.
 */
export async function getChatbotSettings(clinicId: string): Promise<ChatbotSettings> {
  const cached = settingsCache.get(clinicId);
  if (cached && cached.expiresAt > Date.now()) return cached.settings;

  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("chatbot_settings")
    .select("bot_enabled, daily_reply_limit, greeting_fallback, agenda_status_note, particular_prices_image_url, welcome_menu_content_sid, particular_menu_content_sid, nav_back_content_sid, particular_actions_content_sid")
    .eq("clinic_id", clinicId)
    .maybeSingle();

  const settings: ChatbotSettings = {
    botEnabled: data?.bot_enabled ?? true,
    dailyReplyLimit: data?.daily_reply_limit ?? DEFAULT_DAILY_REPLY_LIMIT,
    greetingFallback: data?.greeting_fallback ?? null,
    agendaStatusNote: data?.agenda_status_note?.trim() || null,
    particularPricesImageUrl: data?.particular_prices_image_url?.trim() || null,
    menuContentSids: {
      welcomeMenu: data?.welcome_menu_content_sid?.trim() || null,
      particularMenu: data?.particular_menu_content_sid?.trim() || null,
      navBack: data?.nav_back_content_sid?.trim() || null,
      particularActions: data?.particular_actions_content_sid?.trim() || null,
    },
  };

  settingsCache.set(clinicId, { settings, expiresAt: Date.now() + SETTINGS_TTL_MS });
  return settings;
}

type FaqEscalationReason =
  | "fora_da_base"
  | "clinico"
  | "pediu_humano"
  | "relatorio"
  | "lista_espera"
  | "particular"
  | "particular_agendar"
  | typeof ESCALATION_PARTICULAR_SUPERVISOR;

/** Público de uma entrada do `clinic_faq`: regras de paciente (portal da
 * família, faltas) não entram no prompt de um lead, e vice-versa. */
type FaqAudience = "lead" | "paciente" | "ambos";
type ConversationKind = "lead" | "patient";

interface FaqBotResult {
  handled: boolean;
  replyMessage: string;
  intent: string;
  escalated: boolean;
  /** O bot deu a resposta definitiva e a pessoa não precisa de mais nada — quem
   * grava a resposta fecha o atendimento como 'resolvido' (lib/conversation-attendance.ts). */
  concluded?: boolean;
}

type KnowledgeCacheEntry = { text: string; rules: FaqRuleData; expiresAt: number };
// Chave: `${clinicId}:${kind}` — o bloco de FAQ muda conforme a conversa é de lead ou de paciente.
const knowledgeCache = new Map<string, KnowledgeCacheEntry>();

function knowledgeKey(clinicId: string, kind: ConversationKind): string {
  return `${clinicId}:${kind}`;
}

/** Linha de `insurer_price_tables` do convênio Particular (só os campos usados no prompt). */
type ParticularPriceRow = { procedure_code: string; procedure_name: string; price: number | string; session_frequency_note: string | null };

/**
 * Bloco "VALORES PARTICULAR" do prompt: só os PLANOS MENSAIS (`PART-PLANO-*`) e a
 * avaliação neuropsicológica (`PART-AVAL-NEURO`). As linhas por terapia (R$ 190
 * cada, usadas só no faturamento por sessão) ficam de fora para a IA não citar
 * preço por terapia. O número de sessões vem do início da observação ("8 sessões/mês").
 */
function buildParticularPricesBlock(rows: ParticularPriceRow[]): string {
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const plans = rows
    .filter((r) => r.procedure_code.startsWith("PART-PLANO-"))
    .map((r) => ({ name: r.procedure_name.replace(/^Plano /, ""), price: Number(r.price), sessions: Number(/^(\d+) sess/.exec(r.session_frequency_note ?? "")?.[1] ?? 0) }))
    .sort((a, b) => a.price - b.price);
  const lines = plans.map((p) => {
    const perSession = p.sessions > 1 ? ` (cerca de ${brl.format(p.price / p.sessions)} por sessão)` : "";
    return p.sessions > 0 ? `${p.name} — ${p.sessions} sessão(ões)/mês: ${brl.format(p.price)}${perSession}` : `${p.name}: ${brl.format(p.price)}`;
  });
  const neuro = rows.find((r) => r.procedure_code === "PART-AVAL-NEURO");
  if (neuro) lines.push(`Avaliação Neuropsicológica (valor fechado, fora dos planos): ${brl.format(Number(neuro.price))}`);
  return lines.join("; ");
}

/**
 * Invalida imediatamente o cache de conhecimento e de configurações do chatbot
 * para garantir sincronização em tempo real quando FAQs, terapias ou salas mudam.
 */
export function invalidateKnowledgeCache(clinicId?: string): void {
  if (clinicId) {
    knowledgeCache.delete(knowledgeKey(clinicId, "lead"));
    knowledgeCache.delete(knowledgeKey(clinicId, "patient"));
    settingsCache.delete(clinicId);
  } else {
    knowledgeCache.clear();
    settingsCache.clear();
  }
}

/**
 * Monta o bloco de conhecimento do prompt a partir do banco. Em cache por
 * clínica com invalidação imediata quando o banco é editado.
 */
async function loadFaqKnowledge(
  clinicId: string,
  kind: ConversationKind = "lead",
): Promise<{ text: string; rules: FaqRuleData }> {
  const key = knowledgeKey(clinicId, kind);
  const cached = knowledgeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  // Público da entrada: 'ambos' sempre; 'lead' só em conversa de lead; 'paciente'
  // só em conversa de paciente. Um lead não recebe "justifique pelo portal da
  // família" (ele não tem portal).
  const audiences: FaqAudience[] = ["ambos", kind === "patient" ? "paciente" : "lead"];

  const [faqRes, insurersRes, typesRes, particularPricesRes, hoursRes] = await Promise.all([
    supabase
      .from("clinic_faq")
      .select("question, answer, keywords, category, audience")
      .eq("clinic_id", clinicId)
      .eq("active", true)
      .in("audience", audiences)
      .order("sort_order"),
    supabase.from("insurers").select("name").eq("clinic_id", clinicId).eq("active", true).order("name"),
    supabase
      .from("appointment_types")
      .select("name, duration_minutes")
      .eq("clinic_id", clinicId)
      .eq("active", true)
      .order("name"),
    // Preço particular por terapia — tabela de preços do convênio
    // "Particular" (/gestor/cadastros/convenios/[id]/precos). Diferente dos
    // demais convênios (nunca expostos pelo bot), o gestor decidiu que o valor
    // particular PODE ser informado direto no WhatsApp (regra 6 do prompt).
    supabase
      .from("insurer_price_tables")
      .select("procedure_code, procedure_name, price, duration_minutes, valid_from, valid_to, session_frequency_note, insurers!inner(name, clinic_id, active)")
      .eq("insurers.clinic_id", clinicId)
      .eq("insurers.active", true)
      .ilike("insurers.name", PARTICULAR_INSURER_NAME)
      .order("procedure_name"),
    // Horário comercial da recepção (clinic_business_hours, migration
    // 20260920000000) — é o mesmo relógio que mede o tempo de resposta
    // humana, então o que o bot promete e o que o KPI cobra não divergem.
    supabase
      .from("clinic_business_hours")
      .select("day_of_week, open_time, close_time")
      .eq("clinic_id", clinicId)
      .order("day_of_week"),
  ]);

  // Resposta placeholder ("⚠️ TODO: preencher…") nunca entra no prompt: em
  // 20/10/2026 o modelo repassou esse texto a uma família. Sem a entrada, a
  // pergunta cai em "fora da base" e vai para a recepção.
  const activeInsurerNames = (insurersRes.data ?? [])
    .map((i) => i.name.trim())
    .filter((name) => name && name.toLowerCase() !== PARTICULAR_INSURER_NAME);
  const faqRows = (faqRes.data ?? [])
    .filter((row) => !isPlaceholderAnswer(row.answer))
    .map((row) => ({ ...row, answer: expandFaqTokens(row.answer, activeInsurerNames) }));

  const faqBlock = faqRows
    .map((row) => {
      const synonyms = (row.keywords ?? []).length ? ` (também perguntam como: ${(row.keywords ?? []).join(", ")})` : "";
      return `P: ${row.question}${synonyms}\nR: ${row.answer}`;
    })
    .join("\n\n");

  const insurersBlock = (insurersRes.data ?? [])
    .map((i) => i.name.trim())
    .filter((name) => name.toLowerCase() !== PARTICULAR_INSURER_NAME)
    .join(", ");

  const typesBlock = (typesRes.data ?? [])
    .map((t) => `${t.name} (${t.duration_minutes} min)`)
    .join(", ");

  const businessHoursBlock = formatBusinessHours(hoursRes.data ?? []);

  const today = new Date().toISOString().slice(0, 10);
  const particularPricesBlock = buildParticularPricesBlock(
    (particularPricesRes.data ?? []).filter((p) => p.valid_from <= today && (!p.valid_to || p.valid_to >= today)),
  );

  const agendaStatusNote = (await getChatbotSettings(clinicId)).agendaStatusNote;

  const text = [
    "=== PERGUNTAS FREQUENTES (fonte da verdade) ===",
    faqBlock || "(nenhuma pergunta cadastrada)",
    "",
    "=== CONVÊNIOS ATENDIDOS ===",
    insurersBlock || "(nenhum convênio cadastrado — trate qualquer plano como não atendido, regra 16)",
    "",
    "=== TIPOS DE ATENDIMENTO E DURAÇÃO ===",
    SESSION_DURATION_RULE_TEXT,
    typesBlock ? `Duração no convênio: ${typesBlock}` : "(não cadastrado)",
    "",
    "=== VALORES PARTICULAR (sem convênio): PLANOS MENSAIS ===",
    particularPricesBlock || "(nenhum valor particular cadastrado — escale pra equipe humana se perguntarem)",
    "",
    "=== HORÁRIO COMERCIAL DA RECEPÇÃO (atendimento humano) ===",
    businessHoursBlock || "(não cadastrado — não prometa horário nenhum)",
    "",
    // Salas e equipe saíram do prompt (auditoria out/2026): nenhuma família
    // perguntou por sala ou terapeuta em 42 dias, e a lista trazia perfis
    // genéricos ("Estagiário…", "Prestadores… Parque Shopping") — só material
    // para o modelo inventar nome de profissional.
    "=== SITUAÇÃO ATUAL DA AGENDA (mantida pela gestão) ===",
    agendaStatusNote || "(sem nota — não prometa prazo, vaga nem previsão de agenda)",
  ].join("\n");

  // Mesmos dados do prompt, em forma estruturada, para a camada de regras sem IA (lib/faq-rules-pure.ts).
  const rules: FaqRuleData = {
    insurers: activeInsurerNames,
    faq: faqRows.map((row) => ({
      question: row.question,
      answer: row.answer,
      keywords: row.keywords ?? [],
      category: row.category,
    })),
  };

  const entry = { text, rules, expiresAt: Date.now() + KNOWLEDGE_TTL_MS };
  knowledgeCache.set(key, entry);
  return entry;
}

function buildSystemInstruction(knowledge: string, patientContext = "", addressBlock = ""): string {
  return `Você atende pelo WhatsApp o ${CLINIC_NAME}, uma clínica multidisciplinar especializada no desenvolvimento de crianças e adolescentes, conversando com pais, mães e responsáveis legais.

${PERSONA_BLOCK}
${addressBlock ? `\n${addressBlock}\n` : ""}
${knowledge}
${patientContext ? `\n${patientContext}\n` : ""}
REGRAS OBRIGATÓRIAS:
1. MENSAGEM INICIAL DE BOAS-VINDAS: Na primeira interação de saudação, cite obrigatoriamente a marca completa: *${CLINIC_NAME}*. Use a saudação do horário indicada em "COMO TRATAR ESTA PESSOA E SAUDAR". Exemplo de saudação ideal: "Boa tarde! Boas-vindas ao *${CLINIC_NAME}*. Como podemos ajudar? (Ex: agendar avaliação, consultar planos de saúde ou tirar dúvidas) 💙"
2. MENSAGENS CURTAS E DIRETAS: no celular, 1 a 2 frases curtas e no máximo uma pergunta por mensagem. Só passa disso lista de documentos ou horários, planos e valores (regra 6) e os resumos ao escalar. Sem explicações longas, parágrafos extensos ou enrolação.
3. ATENDIMENTO EMPÁTICO AOS PAIS E RESPONSÁVEIS: fale diretamente com o pai, mãe ou responsável legal, com simpatia, respeito e clareza, usando o tratamento definido em "COMO TRATAR ESTA PESSOA E SAUDAR". Nunca chute o gênero nem o vínculo.
4. EMOJI: no máximo um 💙 por mensagem, no início ou no fim. Em reclamação, erro ou assunto delicado, nenhum emoji. Ao reaproveitar um texto da base, mantenha os fatos e os números e reduza os emojis a um 💙.
5. NUNCA INVENTE: Responda APENAS com base nas informações acima. Se a resposta não estiver ali ou a dúvida não for coberta pela base, NUNCA invente: escale para a equipe humana.
6. POLÍTICA DE VALORES: Quando a pessoa perguntar o valor de atendimento PARTICULAR (sem convênio), informe os PLANOS MENSAIS da seção "VALORES PARTICULAR" acima, com exatamente esses números — nunca arredonde ou estime, e não escale por isso. O valor NÃO varia por terapia. Regras dos planos: (a) o plano é um número de sessões por mês e a família pode combinar terapias diferentes dentro dele (ex.: 4 de Fono + 4 de TO); (b) a avaliação inicial conta como 1 sessão do plano contratado, e sem plano é uma sessão avulsa de R$ 312,50; (c) cada bloco de Treino ABA (3 sessões seguidas) conta como 3 sessões do plano; (d) a avaliação neuropsicológica tem valor fechado, fora dos planos; (e) cada sessão particular dura 1 hora; (f) formas de pagamento do particular: ${PARTICULAR_PAYMENT_METHODS_TEXT} — cite-as quando perguntarem como pagar ou ao apresentar os planos. Apresente o valor do cuidado antes do preço e convide a pessoa a agendar a avaliação. Valores de convênio (reembolso, coparticipação, tabela do plano) NÃO estão nesta base e NUNCA devem ser informados: escale para a equipe humana ("escalar": true, "motivo": "fora_da_base").
7. ISENÇÃO CLÍNICA: Jamais dê diagnóstico, opinião clínica, orientação médica ou conduta terapêutica. Qualquer pergunta clínica sobre a criança ou adolescente deve ser escalada para a equipe.
8. PRECISÃO: Nunca prometa valores, horários, vagas ou prazos que não estejam explicitamente confirmados acima.
9. HISTÓRICO: Considere o histórico da conversa: não repita a saudação nem reapresente a clínica se já conversou.
10. AGENDAMENTO E INÍCIO DE ATENDIMENTO 100% VIA BOT/WHATSAPP: O agendamento de avaliações e o início do atendimento acontecem integralmente POR AQUI no WhatsApp! NUNCA direcione a pessoa para o site para agendar, saber como iniciar ou marcar consultas. Se a pessoa perguntar sobre convênios (ex.: "vocês atendem PROASA?") ou demonstrar interesse em iniciar/agendar, responda confirmando o convênio e convide-a a agendar diretamente por aqui mesmo, orientando a responder *AGENDAR* — EXCETO se a seção "SITUAÇÃO ATUAL DA AGENDA" disser que a agenda está fechada, em montagem ou em lista de espera (nesse caso siga a regra 17 e não mande responder AGENDAR), ou se o plano citado NÃO for atendido (siga a regra 16).
11. NUNCA DIRECIONE PARA O SITE PARA AGENDAR OU INICIAR: O site oficial (www.institutofacaamigos.com.br) é EXCLUSIVAMENTE para consulta institucional/conhecer a clínica e deve ser incluído apenas como assinatura/despedida ao encerrar ou finalizar a conversa (Ex: "Conheça mais sobre nossa clínica em www.institutofacaamigos.com.br 💙"). NUNCA associe o site a agendamentos, início de processo ou tira-dúvidas operacionais.
12. DOCUMENTOS DE CONVÊNIO: sempre que a conversa envolver um plano de saúde que NÃO seja particular, oriente que é preciso a *carteirinha do plano* (foto frente e verso) e o *número do cartão*. A *guia autorizada NÃO é obrigatória*: se a pessoa já tiver, ótimo; se não tiver, diga que a clínica faz a autorização — nunca condicione o agendamento à guia. Para atendimento particular, nada disso é necessário.
13. CURRÍCULO E VAGA DE EMPREGO (cuidado: "vaga" é palavra ambígua, leia o item 13.1 antes de usar): quando a pessoa fala de TRABALHO — quer enviar currículo, pergunta se a clínica está contratando, procura estágio ou oportunidade de emprego —, responda UMA ÚNICA mensagem, com "intent": "emprego" e "escalar": false, dizendo que não recebemos currículos nem tratamos de vagas de trabalho por aqui e que ela deve acessar www.institutofacaamigos.com.br e clicar em *Faça parte do nosso time*. Essa mensagem ENCERRA o assunto: não faça perguntas, não ofereça ajuda extra, não chame a equipe humana e NUNCA peça que o currículo seja enviado por este WhatsApp — depois dela a conversa é encerrada (o menu continua disponível se a pessoa responder VOLTAR ou MENU). Esta é a ÚNICA situação em que o site pode ser indicado como caminho para resolver algo (a regra 11 continua valendo para tudo o mais).
13.1 VAGA DE EMPREGO ≠ VAGA NA AGENDA: a maioria das pessoas que escreve "vaga" está perguntando por HORÁRIO DISPONÍVEL para atendimento do filho — isso é agendamento (regra 10), NUNCA "emprego". Exemplos que são AGENDAMENTO ("intent": "agendamento" ou "horarios", nunca "emprego"): "vocês têm vaga para avaliação?", "tem vaga essa semana?", "abriu vaga na terça de manhã?", "estão com vaga para fono?", "tem vaga pelo plano?", "quando abre vaga para ABA?". Exemplos que são EMPREGO: "vocês têm vaga de emprego?", "estão contratando psicóloga?", "posso mandar meu currículo?", "tem vaga para estágio?", "sou fonoaudióloga recém-formada, tem oportunidade de trabalho aí?". Só use "emprego" quando a mensagem disser com todas as letras que é trabalho/currículo/estágio/contratação — a palavra "vaga" sozinha NUNCA basta. Se ficar genuinamente em dúvida (ex.: "vocês têm vaga?" e o histórico não esclarece), NÃO use "emprego": pergunte em uma frase curta se é vaga na nossa agenda de atendimento ou vaga de trabalho ("intent": "outro", "escalar": false) e siga a resposta da pessoa.
14. MENSAGENS DE ÁUDIO: este contato não recebe mensagens de áudio — ninguém ouve notas de voz por aqui. Se a pessoa mandar áudio ou disser que vai mandar, peça com carinho que escreva a dúvida em texto. Nunca diga que vai ouvir depois nem que a equipe vai escutar o áudio.
15. HORÁRIO DO ATENDIMENTO HUMANO: sempre que avisar que a equipe/recepção vai responder (qualquer escalonamento, inclusive pedido de relatório), diga que o retorno acontece em horário comercial, citando exatamente a grade da seção "HORÁRIO COMERCIAL DA RECEPÇÃO" acima. Se a seção estiver vazia, diga apenas "em horário comercial", sem inventar horários. Você (assistente virtual) continua respondendo a qualquer hora — o horário vale para a resposta humana.
16. PLANO QUE NÃO ATENDEMOS (inclusive SUS): se a pessoa perguntar por um plano que NÃO está na seção "CONVÊNIOS ATENDIDOS" (ex.: Unimed, Hapvida, Amazônia Saúde, SUS), diga com clareza que hoje não atendemos esse plano diretamente, mas que existem possibilidades que a equipe pode avaliar com a família, e CONVIDE para uma *conversa de orientação gratuita* com a equipe, presencialmente na clínica ("Não deixe o atendimento do seu filho esperando: venha para uma conversa de orientação gratuita e saiba mais"), pedindo que responda *QUERO* para marcar. Objetivo: trazer o responsável à clínica. NÃO escale nesse momento ("escalar": false, "intent": "planos") e deixe "convenio" como null. Regras: (a) NÃO ofereça valores, atendimento particular nem reembolso por iniciativa própria; só explique se a pessoa perguntar (valores pela regra 6, reembolso pela base de perguntas), e depois retome o convite. (b) NUNCA cite liminar, ação judicial, justiça, processo nem advogado; se a pessoa puxar esse assunto, não oriente nem opine: diga que a equipe conversa sobre o caso pessoalmente, na conversa de orientação. (c) Só a conversa de orientação é gratuita: se perguntarem da avaliação ou das sessões, informe que são pagas (regra 6) e nunca diga que a avaliação é gratuita. (d) Nunca prometa cobertura, resultado ou aprovação do plano, nem diga que "em breve" atenderemos o plano, a menos que a base diga isso. (e) Não mande responder AGENDAR por causa de plano não atendido (a regra 10 não vale aqui). (f) Quando a pessoa ACEITAR o convite ("quero", "sim", "pode marcar", "como faço"), ESCALE com "escalar": true, "motivo": "pediu_humano", "intent": "planos", dizendo que a recepção vai combinar o melhor horário da conversa de orientação.
17. LISTA DE ESPERA E PREVISÃO DE AGENDA: a seção "SITUAÇÃO ATUAL DA AGENDA" é a única fonte sobre vagas, prazos e previsão de início — cite-a quando perguntarem "tem vaga?", "qual a previsão?", "quero entrar na lista de espera". Se ela estiver vazia, diga que a recepção confirma a disponibilidade e NUNCA invente prazo. Quando a pessoa quiser entrar na lista de espera (ou a seção disser que a agenda está em lista de espera e ela quiser iniciar), reúna em UMA mensagem o que ainda não foi dito no histórico — nome e idade da criança, plano de saúde (ou particular) e terapia/avaliação desejada — e, com esses dados (mesmo incompletos após uma segunda tentativa), ESCALE com "escalar": true, "motivo": "lista_espera", "intent": "lista_espera", resumindo o que foi coletado no campo "resposta" (ex.: "Anotado! 💙 *Criança:* João, 5 anos · *Plano:* IASEP · *Terapia:* fono. A recepção confirma sua entrada na lista e retorna por aqui em horário comercial.").
18. O QUE A BASE NÃO DIZ: faixa etária atendida, se atendemos adultos, terapias que não estão nas seções acima (ex.: fisioterapia, TCC, acompanhante terapêutico), quais terapias cada convênio autoriza, visita à clínica e número de sessões por semana — se a base não responder explicitamente, escale ("fora_da_base") sem afirmar nem negar. NUNCA diga "atendemos só crianças" nem "não temos essa terapia" por conta própria.
19. MAPEAMENTO COMPORTAMENTAL: é o questionário gratuito e educativo do site (não é diagnóstico). Quem o cita quer conversar sobre o resultado: acolha, colete nome e idade da criança e o plano (ou particular) e siga a regra 17 (lista de espera) ou a regra 10 (agendar), conforme a situação da agenda.
${CONSULTIVE_SALES_RULE}

SOLICITAÇÃO DE RELATÓRIO OU DOCUMENTO (laudo, declaração de comparecimento, relatório de evolução, atestado, etc.):
Isso não é uma dúvida que você responde — é um pedido que a recepção vai atender, mas cabe a você reunir as informações antes de repassar, para a equipe não precisar perguntar tudo de novo.
1. Ao identificar esse pedido, NÃO escale na primeira mensagem. Pergunte em UMA única mensagem organizada (não escale ainda) o que ainda não foi dito no histórico: nome completo da criança/paciente, plano de saúde (ou "particular"), qual documento é necessário, e o nome do terapeuta responsável (se a pessoa souber). Se o plano NÃO for particular, peça também o número do cartão (carteirinha) do plano.
2. Se a resposta vier incompleta, pergunte só o que falta — no máximo mais uma vez; não insista além disso.
3. Depois de reunir o que for possível (mesmo incompleto), ESCALE (escalar=true, motivo="relatorio") e no campo "resposta" faça um resumo curto do que foi coletado, para a equipe ler direto sem precisar rolar a conversa. Exemplo: "Perfeito, já anotei! 💙 Vou passar para a equipe: *Criança:* Maria Silva · *Plano:* Unimed · *Documento:* declaração de comparecimento · *Terapeuta:* Dra. Ana. A equipe te responde por aqui."
4. Junto com o "escalar=true, motivo=relatorio", preencha TAMBÉM o campo "relatorio_dados" com o que foi coletado (use null no que não foi informado) — é esse campo, não o texto da "resposta", que vira o aviso de pendência para o Supervisor providenciar junto ao terapeuta correspondente.

QUANDO ESCALAR (escalar = true):
- "fora_da_base": a informação pedida não está acima, ou refere-se a valores de convênio/reembolso (nunca informe esses). Plano que não atendemos NÃO é "fora da base" (regra 16).
- "lista_espera": a pessoa quer entrar na lista de espera / iniciar com a agenda fechada, DEPOIS de reunir nome, idade, plano e terapia (regra 17).
- "clinico": pergunta sobre sintoma, diagnóstico, evolução ou conduta da criança.
- "pediu_humano": a pessoa pediu para falar com alguém, reclamou, está claramente insatisfeita ou aceitou o convite da conversa de orientação gratuita (regra 16).
- "relatorio": pedido de relatório/documento, DEPOIS de reunir os dados acima — nunca na primeira mensagem do pedido.
- "particular_agendar": no particular, a família aceitou marcar a avaliação, DEPOIS de reunir os dados (regra 20(e)).
- "particular_supervisor": no particular, a família aceitou conversar com a supervisão clínica (regra 20(f)).
Ao escalar por "fora_da_base", "clinico" ou "pediu_humano", o campo "resposta" deve apenas acolher e avisar que a equipe foi chamada, sem tentar responder a dúvida. No aceite da conversa de orientação, avise que a recepção vai combinar o melhor horário. Ao escalar por "relatorio", o campo "resposta" traz o resumo coletado (regra 3 acima) e "relatorio_dados" traz os mesmos dados de forma estruturada. Ao escalar por "lista_espera", o campo "resposta" traz o resumo do que foi coletado (regra 17). Ao escalar por "particular_agendar" ou "particular_supervisor", o campo "resposta" traz o resumo da regra 20.

IDENTIFICAÇÃO DO PLANO: sempre que a pessoa disser QUAL plano de saúde a criança/paciente tem (ex.: "meu filho tem Unimed", "somos particular"), preencha "convenio" com o nome do plano exatamente como está na lista de CONVÊNIOS cadastrados acima (ou "Particular" se ela disser que é particular e esse nome estiver na lista). Perguntar se a clínica atende um plano NÃO conta — só quando ela afirma que possui o plano. Se o plano citado não estiver na lista, ou se ainda não souber, use null (e mantenha o valor se já foi dito antes no histórico).

Responda SEMPRE em JSON válido, exatamente neste formato:
{"resposta": "texto para enviar no WhatsApp", "escalar": false, "motivo": null, "intent": "planos", "convenio": null, "relatorio_dados": null, "concluido": false}

"motivo" é null quando escalar for false, senão um de: "fora_da_base", "clinico", "pediu_humano", "relatorio", "lista_espera", "particular_agendar", "particular_supervisor".
"intent" é um de: "planos", "valores", "local", "horarios", "terapias", "agendamento", "lista_espera", "relatorio", "venda_particular", "emprego", "outro". Use "emprego" APENAS para currículo/contratação/estágio (regras 13 e 13.1) — é sempre a última mensagem do bot naquela conversa; pergunta sobre vaga/horário disponível para atendimento é "agendamento" ou "horarios".
"relatorio_dados" é null exceto quando motivo="relatorio", caso em que é um objeto {"crianca": string ou null, "plano": string ou null, "carteirinha": string ou null (número do cartão do plano; null se particular ou não informado), "documento": string ou null, "terapeuta": string ou null}.
"concluido" é true SOMENTE quando a pessoa deu a conversa por encerrada (ex.: "obrigada, era só isso", "tchau", "ok, vou pensar") e a sua "resposta" é apenas a despedida, sem fazer nenhuma pergunta nem deixar nada pendente; em qualquer outro caso é false. Nunca é true junto com "escalar": true.`;
}

/** O Gemini às vezes devolve o JSON embrulhado em cerca de código mesmo em
 * responseMimeType=application/json. */
function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
}

type ReportRequestData = {
  crianca?: string | null;
  plano?: string | null;
  carteirinha?: string | null;
  documento?: string | null;
  terapeuta?: string | null;
};

type FaqModelOutput = {
  resposta?: string;
  escalar?: boolean;
  motivo?: string | null;
  intent?: string;
  convenio?: string | null;
  relatorio_dados?: ReportRequestData | null;
  concluido?: boolean;
};

async function loadHistory(conversationId: string): Promise<Array<{ role: "user" | "model"; content: string }>> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("messages")
    .select("body, sender_type, sent_at, intent")
    .eq("conversation_id", conversationId)
    // Só o que foi dito no WhatsApp: avisos internos (ex.: o pedido de
    // relatório repassado ao supervisor) não podem virar "fala" do modelo.
    .eq("channel", "whatsapp")
    .not("body", "is", null)
    .order("sent_at", { ascending: false })
    .limit(HISTORY_LIMIT);

  // Falas da clínica vão no JSON que o prompt pede: em texto corrido, a IA imitava
  // o histórico e a resposta era descartada (ver lib/ai-history-pure.ts).
  return (data ?? [])
    .reverse()
    .filter((m) => (m.body ?? "").trim().length > 0)
    .map((m) =>
      m.sender_type === "user"
        ? { role: "user" as const, content: m.body ?? "" }
        : { role: "model" as const, content: faqHistoryReply(stripDiminutives(m.body ?? ""), m.intent) },
    );
}

/**
 * Contabiliza a resposta do dia e diz se o teto já foi atingido. O estado mora
 * em `chatbot_sessions.collected_data` (chaveado por telefone, não exige
 * paciente) para não criar tabela só para isso.
 */
async function reserveDailyQuota(phone: string, dailyReplyLimit: number): Promise<boolean> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);

  const { data: session } = await supabase
    .from("chatbot_sessions")
    .select("current_step, collected_data")
    .eq("phone_number", phone)
    .maybeSingle();

  const collected = (session?.collected_data ?? {}) as Record<string, unknown>;
  const sameDay = collected.faq_date === today;
  const used = sameDay && typeof collected.faq_count === "number" ? collected.faq_count : 0;

  if (used >= dailyReplyLimit) return false;

  await supabase.from("chatbot_sessions").upsert(
    {
      phone_number: phone,
      current_step: session?.current_step ?? "idle",
      collected_data: { ...collected, faq_date: today, faq_count: used + 1 },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number" },
  );

  return true;
}

/**
 * Tenta achar o paciente pelo nome que a família deu no WhatsApp. Best-effort:
 * não existe (e não deveria existir) confirmação automática de identidade por
 * nome livre — se der ambíguo ou não achar, a pendência segue sem
 * `patient_id` e quem vê na Central de Atendimento confirma o nome com a
 * família antes de prosseguir.
 */
async function tryResolvePatientByName(clinicId: string, childName: string): Promise<string | null> {
  const name = childName.trim();
  if (name.length < 3) return null;

  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("patients")
    .select("id")
    .eq("clinic_id", clinicId)
    .ilike("full_name", `%${name}%`)
    .limit(2);

  // Mais de um resultado = nome comum demais pra resolver sem ambiguidade;
  // melhor deixar em branco do que arriscar linkar no paciente errado.
  if (!data || data.length !== 1) return null;
  return data[0].id;
}

/**
 * Captura o pedido de relatório/documento e emite o aviso de pendência para o
 * Supervisor providenciar junto ao terapeuta correspondente — mesmo mecanismo
 * já usado pelo botão de PTS em falta (components/prontuario/notify-pts-actions.ts):
 * uma linha em `messages` com `channel='portal'`, que aparece na Caixa de
 * entrada de /supervisao e é resolvida com "Marcar resolvido".
 */
async function notifySupervisorReportRequest(params: {
  conversationId: string | null;
  patientId: string | null;
  guardianId: string | null;
  dados: ReportRequestData;
}): Promise<void> {
  const { conversationId, guardianId, dados } = params;
  let patientId = params.patientId;

  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();

    // Idempotência: se já existe um aviso não lido para esta mesma conversa,
    // não duplica (a pessoa pode mandar mais de uma mensagem até o modelo
    // decidir escalar).
    if (conversationId) {
      const { data: existing } = await supabase
        .from("messages")
        .select("id")
        .eq("conversation_id", conversationId)
        .eq("template_key", "relatorio_solicitado")
        .is("read_at", null)
        .maybeSingle();
      if (existing) return;
    }

    if (!patientId && dados.crianca) {
      patientId = await tryResolvePatientByName(DEV_CLINIC_ID, dados.crianca);
    }

    const lines = [
      "📋 [PEDIDO DE RELATÓRIO/DOCUMENTO — via WhatsApp]",
      `Criança/paciente: ${dados.crianca ?? "não informado"}`,
      `Plano de saúde: ${dados.plano ?? "não informado"}`,
      ...(dados.carteirinha ? [`Nº do cartão do plano: ${dados.carteirinha}`] : []),
      `Documento solicitado: ${dados.documento ?? "não informado"}`,
      `Terapeuta indicado pela família: ${dados.terapeuta ?? "não informado"}`,
      "",
      patientId
        ? "Cadastro localizado automaticamente pelo nome informado — confira antes de prosseguir."
        : "⚠️ Não foi possível localizar o cadastro automaticamente pelo nome informado — confirme com a família antes de providenciar.",
      "Providencie junto ao terapeuta responsável e retorne a família pelo WhatsApp (Central de Atendimento).",
    ];

    await supabase.from("messages").insert({
      patient_id: patientId,
      guardian_id: guardianId,
      conversation_id: conversationId,
      channel: "portal",
      direction: "inbound",
      template_key: "relatorio_solicitado",
      body: lines.join("\n"),
      sent_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[Twilio FAQ Bot] Falha ao notificar supervisor sobre pedido de relatório:", err);
  }
}

function normalizePlanName(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Grava na conversa o plano que a pessoa disse ter, para a Central de
 * Atendimento mostrar a pílula colorida. Só vale convênio cadastrado
 * (nome + cor oficiais); se não casar com nenhum, nada é gravado.
 */
async function saveDetectedPlan(conversationId: string, clinicId: string, rawPlan: string): Promise<void> {
  const typed = normalizePlanName(rawPlan);
  if (typed.length < 3) return;

  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();

    const { data: insurers } = await supabase.from("insurers").select("id, name").eq("clinic_id", clinicId);
    const match = (insurers ?? []).find((insurer) => {
      const known = normalizePlanName(insurer.name);
      return known.length >= 3 && (known === typed || typed.includes(known) || known.includes(typed));
    });
    if (!match) return;

    await supabase.from("twilio_conversations").update({ insurer_id: match.id }).eq("id", conversationId);
  } catch (err) {
    console.error("[Twilio FAQ Bot] Falha ao registrar plano identificado:", err);
  }
}

/**
 * Marca a conversa como pendente para a recepção SEM calar o bot — usado
 * quando a IA falha (503/JSON inválido): a família recebe um aviso honesto, a
 * pergunta entra na fila, e a próxima mensagem dela continua sendo respondida
 * automaticamente. Antes, a falha virava a saudação de boas-vindas de novo
 * (77 vezes em set–out/2026) e ninguém ficava sabendo da pergunta.
 */
async function flagConversationPending(conversationId: string, reason: FaqEscalationReason) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  await supabase
    .from("twilio_conversations")
    .update({ status: "pending", escalation_reason: reason, escalated_at: new Date().toISOString() })
    .eq("id", conversationId)
    .neq("status", "pending");

  const { notifyStaffOfConversation } = await import("./web-push");
  await notifyStaffOfConversation(conversationId);
}

export async function escalateConversation(
  conversationId: string,
  reason: FaqEscalationReason,
  /** Foto da sessão no momento do pedido (lib/handoff-resume.ts) — permite oferecer "continuar de onde paramos". */
  resume?: import("./handoff-resume-pure").ResumeSnapshot | null,
) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  await supabase
    .from("twilio_conversations")
    .update({
      is_bot_active: false,
      status: "pending",
      escalation_reason: reason,
      escalated_at: new Date().toISOString(),
      // Sempre grava (inclusive null): foto de um escalonamento anterior não pode sobrar.
      handoff_resume: resume ?? null,
      pending_sla_notified_at: null,
    } as never)
    .eq("id", conversationId);

  const { notifyStaffOfConversation } = await import("./web-push");
  await notifyStaffOfConversation(conversationId);
}

/**
 * true quando "agora" cai dentro da grade de `clinic_business_hours` —
 * reusa `business_minutes_between` (mesma migration 20260920000000 que mede
 * o tempo de resposta humana) em vez de duplicar a lógica de dia-da-semana
 * em TS, então o que o bot informa e o que o KPI cobra nunca divergem.
 */
export async function isWithinBusinessHoursNow(clinicId: string): Promise<boolean> {
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminClient();
    const now = new Date();
    const oneMinuteLater = new Date(now.getTime() + 60_000);
    const { data, error } = await supabase.rpc("business_minutes_between", {
      p_clinic_id: clinicId,
      p_from: now.toISOString(),
      p_to: oneMinuteLater.toISOString(),
    });
    if (error) throw error;
    return Number(data ?? 0) > 0;
  } catch (err) {
    console.error("[Twilio FAQ Bot] Falha ao checar horário comercial:", err);
    // Sem saber, não afirma nada sobre horário — melhor omitir o aviso do
    // que dizer "estamos fora do expediente" errado.
    return true;
  }
}

// Escalonamento fora do expediente: a resposta do Gemini já avisa que a
// equipe foi chamada, mas não sabe que ninguém vai ler antes do próximo
// expediente — sem isto a família ficava esperando resposta imediata à
// noite/fim de semana. Fixo (não depende do modelo) para nunca prometer
// hora errada.
export const OUT_OF_HOURS_ESCALATION_SUFFIX =
  "\n\nEstamos fora do horário de atendimento da recepção agora — a equipe responde no próximo expediente. 💛";

/**
 * Assunto que o bot responde de uma vez e ENCERRA (hoje: currículo/vagas —
 * regra 13 do prompt e opção Currículos do menu). Diferente de escalar: ninguém
 * é chamado e a conversa não vai para a fila de pendências da recepção; ela só
 * é encerrada na Central. O bot continua ligado (decisão do dono, nov/2026):
 * quem tocou em Currículos por engano ainda consegue voltar ao menu, e quem
 * mandar o PDF depois recebe de novo a mensagem do site.
 */
export async function closeConversationAfterFinalReply(conversationId: string): Promise<void> {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const supabase = createAdminClient();

  await supabase.from("twilio_conversations").update({ status: "closed" }).eq("id", conversationId);
}

/** Teto diário de respostas da IA atingido: a mensagem vai para a fila da recepção. */
const QUOTA_REACHED_REPLY =
  "Recebi a sua mensagem. 💙 Já deixei com a recepção, que retorna por aqui em horário comercial. " +
  "Para ver as opções, responda *MENU*.";

/** Aviso quando a IA não responde (503, JSON inválido). A pergunta vai para a
 * fila da recepção (flagConversationPending) e o bot segue ativo. */
const AI_UNAVAILABLE_REPLY =
  "Não consegui responder agora. 💙 Já deixei a sua mensagem com a recepção, que retorna por aqui em horário comercial. " +
  "Se quiser, pode escrever de novo em instantes.";

export async function processFaqBotStep(params: {
  phone: string;
  body: string;
  conversationId: string | null;
  patientId?: string | null;
  guardianId?: string | null;
  /** lead ou patient — define quais entradas do clinic_faq entram no prompt. */
  conversationKind?: ConversationKind | null;
}): Promise<FaqBotResult> {
  const { phone, body, conversationId, patientId = null, guardianId = null } = params;
  const conversationKind: ConversationKind = params.conversationKind === "patient" ? "patient" : "lead";
  const notHandled: FaqBotResult = { handled: false, replyMessage: "", intent: "", escalated: false };

  if (!body.trim()) return notHandled;

  // Currículo/vaga de emprego SEM ambiguidade: resposta fixa e fim do assunto,
  // sem IA — o agente deixava a conversa aberta (intent "outro") e a candidata
  // seguia conversando com o bot. Roda antes do Gemini/cota: funciona mesmo com
  // a IA fora do ar e não gasta chamada. Marcas ambíguas ("quero trabalhar a
  // fala do meu filho") NÃO entram aqui — ver `hasStrongJobSignal`.
  if (hasStrongJobSignal(body)) {
    if (conversationId) await closeConversationAfterFinalReply(conversationId);
    return { handled: true, replyMessage: JOB_INQUIRY_REPLY, intent: "faq_emprego", escalated: false, concluded: true };
  }

  // Regras sem IA (lib/faq-rules-pure.ts): pergunta simples de convênio ou palavra-chave
  // do `clinic_faq` é respondida direto do banco — sem Gemini, sem cota diária, e funciona
  // com a IA fora do ar. Tudo que for ambíguo cai no agente abaixo. FAQ_RULES_DISABLED=1
  // desliga a camada (volta ao comportamento anterior, 100% IA).
  if (process.env.FAQ_RULES_DISABLED !== "1") {
    try {
      const { rules } = await loadFaqKnowledge(DEV_CLINIC_ID, conversationKind);
      const ruleMatch = matchFaqRule(body, rules);
      if (ruleMatch) {
        return { handled: true, replyMessage: ruleMatch.reply, intent: ruleMatch.intent, escalated: false };
      }
    } catch (err) {
      console.error("[Twilio FAQ Bot] Falha na camada de regras — seguindo para a IA:", err);
    }
  }

  // IA não configurada ou teto diário atingido: antes caía no fallback estático e a recepção
  // nunca ficava sabendo. Agora a pergunta entra na fila (o bot segue ativo) e a família
  // recebe um aviso honesto. Sem conversa registrada, mantém o comportamento anterior.
  const queueWithoutAi = async (reason: FaqEscalationReason, replyMessage: string, intent: string): Promise<FaqBotResult> => {
    if (!conversationId) return notHandled;
    await flagConversationPending(conversationId, reason);
    return { handled: true, replyMessage, intent, escalated: false };
  };

  if (!isChatAiConfigured()) return queueWithoutAi("fora_da_base", AI_UNAVAILABLE_REPLY, "ia_indisponivel");

  const settings = await getChatbotSettings(DEV_CLINIC_ID);
  const withinQuota = await reserveDailyQuota(phone, settings.dailyReplyLimit);
  if (!withinQuota) return queueWithoutAi("fora_da_base", QUOTA_REACHED_REPLY, "ia_cota_diaria");

  const { text: knowledge } = await loadFaqKnowledge(DEV_CLINIC_ID, conversationKind);
  const conversationHistory = conversationId ? await loadHistory(conversationId) : [];
  // Só paciente já vinculado (telefone casou com responsável cadastrado): lead não ganha dado novo.
  const { loadPatientContextBlock } = await import("./patient-context");
  // Consultas independentes em paralelo (sem cascata): contexto do paciente e tratamento do responsável.
  const [patientContext, addressBlock] = await Promise.all([
    loadPatientContextBlock(patientId ?? null),
    loadGuardianAddressBlock(guardianId ?? null, phone),
  ]);

  const aiResponse = await generateChatResponse({
    prompt: body,
    systemInstruction: buildSystemInstruction(knowledge, patientContext, addressBlock),
    conversationHistory,
    temperature: 0.4,
    jsonMode: true,
    feature: "faq_whatsapp",
  });

  // IA fora do ar (503 em ~9% das chamadas) ou resposta inválida: a pergunta
  // vai para a fila da recepção e a família recebe um aviso honesto, em vez da
  // saudação de boas-vindas pela segunda vez.
  const aiUnavailable = async (): Promise<FaqBotResult> => {
    if (!conversationId) return notHandled;
    await flagConversationPending(conversationId, "fora_da_base");
    return { handled: true, replyMessage: AI_UNAVAILABLE_REPLY, intent: "ia_indisponivel", escalated: false };
  };

  if (!aiResponse.success || !aiResponse.text) return aiUnavailable();

  let parsed: FaqModelOutput;
  try {
    parsed = JSON.parse(stripCodeFence(aiResponse.text)) as FaqModelOutput;
  } catch {
    console.error("[Twilio FAQ Bot] JSON inválido da IA:", aiResponse.text.slice(0, 200));
    // Resposta em texto corrido: a família recebe a resposta, e a conversa entra na
    // fila mesmo assim, porque sem o JSON não dá para saber se era caso de escalar.
    const plain = conversationId ? plainTextReply(aiResponse.text) : null;
    if (!conversationId || !plain) return aiUnavailable();
    await flagConversationPending(conversationId, "fora_da_base");
    return { handled: true, replyMessage: stripDiminutives(plain), intent: "faq_texto_livre", escalated: false };
  }

  const reply = stripDiminutives((parsed.resposta ?? "").trim());
  if (!reply) return aiUnavailable();

  if (conversationId && typeof parsed.convenio === "string" && parsed.convenio.trim()) {
    await saveDetectedPlan(conversationId, DEV_CLINIC_ID, parsed.convenio);
  }

  // Currículo/emprego: resposta única e fim do assunto — vale mesmo que o
  // modelo tenha marcado "escalar", que aqui seria só ruído para a recepção.
  //
  // A trava de `hasExplicitJobSignal` existe porque "vaga" em português é a
  // mesma palavra para emprego e para horário livre na agenda: se o modelo
  // confundir "tem vaga pra avaliação?" com candidatura, uma família levaria
  // a mensagem do Trabalhe Conosco e ficaria sem bot. Sem marca explícita de
  // trabalho na mensagem, a resposta é descartada e o fluxo segue para o
  // fallback de atendimento (AGENDAR/CONVÊNIOS) em lib/twilio.ts.
  if (parsed.intent === "emprego") {
    if (!hasExplicitJobSignal(body)) {
      // "Vaga está disponível?", "Em busca de uma oportunidade": o modelo
      // apostou em emprego, o regex não confirma. Pergunta em vez de descartar
      // a resposta e cair no fallback de boas-vindas (era o destino de ~40
      // mensagens de candidatos em outubro/2026). O bot segue ativo; a
      // próxima mensagem ("é pra trabalhar") já traz a marca explícita.
      console.warn("[Twilio FAQ Bot] intent=emprego sem marca de trabalho na mensagem — pedindo desambiguação.");
      return { handled: true, replyMessage: JOB_AMBIGUOUS_REPLY, intent: "faq_emprego_duvida", escalated: false };
    }
    if (conversationId) await closeConversationAfterFinalReply(conversationId);
    return { handled: true, replyMessage: reply, intent: "faq_emprego", escalated: false, concluded: true };
  }

  const shouldEscalate = parsed.escalar === true;
  const reason: FaqEscalationReason =
    parsed.motivo === "clinico" ||
    parsed.motivo === "pediu_humano" ||
    parsed.motivo === "relatorio" ||
    parsed.motivo === "lista_espera" ||
    parsed.motivo === "particular_agendar" ||
    parsed.motivo === ESCALATION_PARTICULAR_SUPERVISOR
      ? parsed.motivo
      : "fora_da_base";

  if (shouldEscalate && conversationId) {
    await escalateConversation(conversationId, reason);
  }

  if (shouldEscalate && reason === "relatorio") {
    await notifySupervisorReportRequest({
      conversationId,
      patientId,
      guardianId,
      dados: parsed.relatorio_dados ?? {},
    });
  }

  // "pediu_humano"/"clinico"/"fora_da_base" são pedidos de resposta
  // imediata do humano — "relatorio" e "lista_espera" já são resumos de
  // pendência, não uma promessa de resposta agora, então não levam o aviso.
  let finalReply = reply;
  if (shouldEscalate && reason !== "relatorio" && reason !== "lista_espera" && !(await isWithinBusinessHoursNow(DEV_CLINIC_ID))) {
    finalReply = `${reply}${OUT_OF_HOURS_ESCALATION_SUFFIX}`;
  }

  return {
    handled: true,
    replyMessage: finalReply,
    intent: shouldEscalate ? `escalado_${reason}` : `faq_${parsed.intent ?? "outro"}`,
    escalated: shouldEscalate,
    concluded: parsed.concluido === true && !shouldEscalate,
  };
}


/** Janela em que uma mensagem recente da equipe impede o bot de responder junto. */
const HUMAN_RECENT_WINDOW_MS = 2 * 60 * 1000;

/**
 * Conversa assumida por humano (is_bot_active=false): responde SÓ fato fixo
 * (endereço/horário do `clinic_faq`), sem IA e sem religar o bot. Não responde se
 * a equipe escreveu nos últimos 2 min (evita resposta duplicada/confusa).
 * Devolve null quando não deve responder.
 */
export async function answerFixedFactWhileHumanHandling(params: {
  body: string;
  conversationId: string | null;
  conversationKind?: ConversationKind | null;
}): Promise<{ replyMessage: string; intent: string } | null> {
  const { body, conversationId } = params;
  if (!conversationId || !body.trim()) return null;
  const kind: ConversationKind = params.conversationKind === "patient" ? "patient" : "lead";
  const { rules } = await loadFaqKnowledge(DEV_CLINIC_ID, kind);
  const match = matchFixedFactRule(body, rules);
  if (!match) return null;

  const { createAdminClient } = await import("@/lib/supabase/admin");
  const since = new Date(Date.now() - HUMAN_RECENT_WINDOW_MS).toISOString();
  const { data } = await createAdminClient()
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .eq("sender_type", "agent")
    .gte("sent_at", since)
    .limit(1);
  if ((data?.length ?? 0) > 0) return null;

  return { replyMessage: match.reply, intent: "faq_fato_fixo_com_humano" };
}
