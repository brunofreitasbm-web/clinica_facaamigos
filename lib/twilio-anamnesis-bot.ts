import { createAdminClient } from "@/lib/supabase/admin";
import { detectHumanRequest } from "@/lib/human-request-pure";
import { buildResumeSnapshot, type ResumeSnapshot } from "@/lib/handoff-resume-pure";
import { formatE164Phone } from "@/lib/twilio";
import { resetChatbotSession } from "@/lib/chatbot-session";
import { runAfterResponse } from "@/lib/after-response";
import { enrichLeadFromDocuments, registerLeadMedia, upsertWhatsappLead } from "@/lib/whatsapp-lead";
import { normalizeEmail, normalizeFullName, type LeadDocKind } from "@/lib/whatsapp-lead-pure";
import {
  BOT_THERAPY_VALUES,
  MAX_TEXT_REPLIES_FOR_DOCUMENT,
  assignDocumentSlots,
  canonicalAnamnesisStep,
  isAgendarIntent,
  isBareAgendarCommand,
  isDoneAnswer,
  isNoDocumentAnswer,
  isOrientationAccept,
  parseExitCommand,
  parseFullNameAnswer,
  parsePlanAnswer,
  parseTherapiesAnswer,
  parseYesNo,
  planOptionsText,
  planQuestion,
  type PlanOption,
  type TherapyOption,
} from "@/lib/anamnesis-bot-pure";
import { IASEP_NOTICE_INTENT, IASEP_NOTICE_REPLY, isIasepInsurerName, isIasepNoticeActive } from "@/lib/iasep-agenda-notice-pure";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { registerBotDraftFiles, syncBotDraft } from "@/lib/registration-drafts-bot";
import {
  DUPLICATE_MEDIA_REPLY,
  PARTIAL_UNSUPPORTED_NOTE,
  RETRY_MEDIA_REPLY,
  UNSUPPORTED_MEDIA_REPLY,
  buildStoragePointer,
  collectMediaItems,
  splitCardPointers,
  summarizeMediaSave,
  type MediaItem,
} from "@/lib/whatsapp-media-pure";
import { normalizeSearchText } from "@/lib/text-normalize";

interface TwilioIncomingParams {
  from: string;
  body: string;
  mediaUrl0?: string;
  mediaContentType0?: string;
  /** Todos os anexos da mensagem; sem ele vale só `mediaUrl0`. */
  media?: MediaItem[];
  /** Conversa da Central de Atendimento (grava o plano identificado). */
  conversationId?: string | null;
}

/** `escalate`: o lead pediu ATENDENTE — o roteador (lib/twilio.ts) passa a conversa para a equipe. */
type AnamnesisStepResult = {
  handled: boolean;
  replyMessage: string;
  escalate?: boolean;
  /** Intent a gravar quando a resposta é de outra tela (aviso do IASEP, menu Particular). */
  intent?: string;
  /** Etapa em que o lead estava ao pedir atendente (antes de a sessão ser zerada): base do "continuar de onde paramos". */
  resume?: ResumeSnapshot | null;
};

function normalizeText(text: string): string {
  return normalizeSearchText(text || "");
}

function cleanCPF(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * Converte data no formato DD/MM/AAAA (como as famílias digitam no WhatsApp)
 * para AAAA-MM-DD (formato aceito pela coluna `date` do Postgres). Retorna
 * null se o texto não for uma data válida.
 */
function parseBrazilianDate(raw: string): string | null {
  const match = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));
  const isValid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!isValid || date > new Date()) return null;

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Grava a etapa e os dados coletados na sessão do bot e espelha no rascunho da
 * fila de Pendências da recepção (lib/registration-drafts-bot.ts) — é o que faz
 * todo lead que já deu algum dado aparecer lá, mesmo se abandonar o fluxo.
 */
async function persistStep(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  step: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
): Promise<void> {
  await supabase
    .from("chatbot_sessions")
    .update({
      current_step: step,
      collected_data: data,
      updated_at: new Date().toISOString(),
    })
    .eq("phone_number", phone);
  await syncBotDraft({ phone, data, step });
}

/**
 * Guarda TODOS os anexos da mensagem da etapa de mídia como documentos do
 * lead (bucket privado `clinic-documents`, via lib/whatsapp-lead.ts) e devolve
 * os ponteiros `storage://clinic-documents/<path>` no lugar da URL do arquivo
 * — nunca a URL crua do Twilio (exige autenticação e some). Sem nenhum arquivo
 * salvo NÃO se avança de etapa: `reply` pede o reenvio. O lead nasce (ou é
 * reaproveitado) aqui, com o nome/nascimento já coletados; o id fica em
 * `data.lead_patient_id` para a requisição não duplicar o paciente.
 */
async function saveStepMedia(
  params: TwilioIncomingParams,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  kind: LeadDocKind,
  missingReply: string,
): Promise<{ ok: true; pointers: string[]; note: string } | { ok: false; reply: string }> {
  const media = collectMediaItems(params);
  if (media.length === 0) return { ok: false, reply: missingReply };

  const result = await registerLeadMedia({
    identity: {
      phone,
      childName: data.child_name,
      childBirthDate: data.child_birth_date,
      guardianName: data.guardian_name,
      guardianCpf: data.guardian_cpf,
      guardianEmail: data.guardian_email,
    },
    media,
    kind,
  });

  const summary = summarizeMediaSave(result);
  if (summary.status === "unsupported") return { ok: false, reply: UNSUPPORTED_MEDIA_REPLY };
  // Mesmo arquivo reenviado (carteirinha na etapa do RG, por exemplo): avisa e
  // mantém a etapa — avançar com ele gravaria o documento errado.
  if (summary.status === "content_duplicate") return { ok: false, reply: DUPLICATE_MEDIA_REPLY };
  if (summary.status === "retry") return { ok: false, reply: RETRY_MEDIA_REPLY };

  // Reentrega do Twilio (mesma MediaUrl) de um arquivo de etapa ANTERIOR: o
  // registro de mídia devolve o documento já salvo (duplicata), e sem esta
  // guarda a Guia reentregue viraria a "frente da carteirinha". Ponteiro já
  // gravado em `data` = replay; a resposta da primeira entrega já saiu, então
  // silêncio e nenhuma mudança de etapa. (Se a primeira entrega caiu ANTES de
  // gravar a etapa, o ponteiro ainda não está em `data` e o fluxo avança.)
  const knownPointers = new Set(
    [
      data.laudo_pdf_url,
      data.guia_pdf_url,
      data.carteirinha_frente_url,
      data.carteirinha_verso_url,
      data.documento_identidade_url,
    ].filter(Boolean),
  );
  if (summary.pointers.some((p) => knownPointers.has(p))) return { ok: false, reply: "" };

  const patientId = result.patientId;
  if (patientId) {
    data.lead_patient_id = patientId;
    // Anexa os documentos ao rascunho da fila de Pendências (a recepção vê os
    // arquivos e a pílula acende sem abrir a conversa).
    await registerBotDraftFiles({ phone, documentIds: result.documentIds, patientId });
    if (result.saved > 0 || result.adopted > 0) {
      // IA completa o cadastro do lead em segundo plano (só campos em branco).
      runAfterResponse("enriquecer lead (anamnese)", () => enrichLeadFromDocuments(patientId));
    }
  }
  return { ok: true, pointers: summary.pointers, note: summary.unsupportedNote ? PARTIAL_UNSUPPORTED_NOTE : "" };
}

/**
 * Pede o Documento de Identidade (RG ou CNH) do responsável. Junto com a
 * carteirinha é o que permite a recepção validar a elegibilidade junto ao
 * plano — e de onde a IA tira o CPF, que deixou de ser digitado.
 */
async function askDocumentoIdentidade(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  intro: string,
): Promise<AnamnesisStepResult> {
  data.rg_requested_at = new Date().toISOString();
  await persistStep(supabase, phone, "awaiting_documento_identidade", data);

  return {
    handled: true,
    replyMessage: `${intro}\n\nPor último, envie uma foto do *RG ou CNH do responsável*. 📄`,
  };
}

/**
 * Número do cartão: a IA lê da carteirinha (enrichLeadFromDocuments grava em
 * `patient_insurance`). Só quando a leitura não achou é que perguntamos —
 * mesmo padrão do bot de convênio (lib/twilio-intake-bot.ts).
 */
async function finishOrAskCardNumber(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  intro: string,
): Promise<AnamnesisStepResult> {
  if (!data.card_number && data.lead_patient_id) {
    const { data: insurance } = await supabase
      .from("patient_insurance")
      .select("card_number")
      .eq("patient_id", data.lead_patient_id)
      .not("card_number", "is", null)
      .limit(1)
      .maybeSingle();
    if (insurance?.card_number) data.card_number = insurance.card_number;
  }
  if (data.card_number) {
    const done = await finalizeAnamnesisRequest(supabase, phone, data);
    return { ...done, replyMessage: intro ? `${intro}\n\n${done.replyMessage}` : done.replyMessage };
  }

  await persistStep(supabase, phone, "awaiting_card_number", data);
  return {
    handled: true,
    replyMessage: `${intro ? `${intro}\n\n` : ""}Não consegui ler o número na carteirinha. Digite o *número do cartão* do plano:`,
  };
}

/**
 * Documento do lead que chegou por fora da etapa (ex.: a foto do RG que a
 * ingestão "a frio" guardou antes desta correção) e ainda não está em `data`.
 */
async function findUnclaimedLeadDocument(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
): Promise<string | null> {
  if (!data.lead_patient_id) return null;
  const known = new Set(
    [data.laudo_pdf_url, data.guia_pdf_url, data.carteirinha_frente_url, data.carteirinha_verso_url].filter(Boolean),
  );
  let query = supabase
    .from("documents")
    .select("storage_path, uploaded_at")
    .eq("patient_id", data.lead_patient_id)
    .eq("source", "whatsapp")
    .order("uploaded_at", { ascending: false })
    .limit(10);
  if (data.rg_requested_at) query = query.gte("uploaded_at", data.rg_requested_at);
  const { data: docs } = await query;
  for (const doc of (docs ?? []) as { storage_path: string }[]) {
    const pointer = buildStoragePointer(doc.storage_path);
    if (!known.has(pointer)) return pointer;
  }
  return null;
}

/**
 * Mensagem única enviada ao lead de convênio após receber documentos e
 * informações. Não prometemos prazo: a devolutiva depende da autorização do
 * plano de saúde, que não está sob controle da clínica.
 */
const CONVENIO_DOCS_RECEIVED_MESSAGE =
  "Tudo certo! 🎉 Recebemos os documentos. A supervisão vai conferir e solicitar a autorização ao plano.\n\n" +
  "O prazo depende da liberação do plano de saúde. Assim que a autorização sair, avisamos por aqui para marcarmos a avaliação. 💙";

const PENDING_STATUS_MESSAGE =
  "Sua solicitação está em análise pela supervisão. 💙 Assim que for validada, enviamos os horários por aqui. " +
  "Se tiver alguma dúvida, é só escrever.";

/**
 * Insere a requisição na fila de aprovação do supervisor com Laudo, Carteirinha
 * e número do cartão (e a Guia, quando o responsável já a tem — é opcional:
 * sem ela, a clínica autoriza), e coloca a sessão em `pending_supervisor`.
 */
async function finalizeAnamnesisRequest(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
): Promise<AnamnesisStepResult> {
  // Paciente-lead já criado a partir dos documentos (ou o do telefone/criança):
  // a requisição precisa carregá-lo, senão `book_anamnesis_slot_atomic` cria um
  // paciente NOVO quando `patient_id` é nulo e o lead fica duplicado.
  let leadPatientId: string | null = data.lead_patient_id ?? null;
  if (!leadPatientId) {
    const lead = await upsertWhatsappLead({
      phone,
      childName: data.child_name,
      childBirthDate: data.child_birth_date,
      guardianName: data.guardian_name,
      guardianCpf: data.guardian_cpf,
      guardianEmail: data.guardian_email,
    });
    leadPatientId = lead?.patientId ?? null;
    if (leadPatientId) data.lead_patient_id = leadPatientId;
  }

  // CPF não é mais digitado: vem do RG/CNH lido pela IA (guardians.cpf). A
  // coluna é NOT NULL, então sem leitura vai vazio e a recepção completa.
  if (!data.guardian_cpf && leadPatientId) {
    const { data: guardian } = await supabase
      .from("guardians")
      .select("cpf")
      .eq("patient_id", leadPatientId)
      .not("cpf", "is", null)
      .limit(1)
      .maybeSingle();
    if (guardian?.cpf) data.guardian_cpf = guardian.cpf;
  }

  const { data: reqData, error: reqErr } = await supabase
    .from("anamnesis_scheduling_requests")
    .insert({
      guardian_name: data.guardian_name,
      guardian_phone: phone,
      guardian_cpf: data.guardian_cpf ?? "",
      child_name: data.child_name,
      child_birth_date: data.child_birth_date,
      laudo_pdf_url: data.laudo_pdf_url,
      guia_pdf_url: data.guia_pdf_url,
      carteirinha_frente_url: data.carteirinha_frente_url,
      carteirinha_verso_url: data.carteirinha_verso_url,
      card_number: data.card_number,
      is_private: data.is_private === true,
      desired_specialties: Array.isArray(data.therapies) && data.therapies.length > 0 ? data.therapies : null,
      patient_id: leadPatientId,
      status: "pendente_supervisor",
    })
    .select("id")
    .single();

  if (reqErr || !reqData) {
    // Os documentos e o lead já estão salvos (a supervisão os enxerga no painel
    // de leads), então não fingimos que a solicitação entrou na fila de
    // validação: avisamos que a equipe entra em contato e liberamos a sessão.
    console.error("[Anamnesis Request Insert Error]:", reqErr?.message);
    // A sessão é zerada logo abaixo: antes disso o rascunho da fila de
    // Pendências guarda o que o responsável já informou.
    await syncBotDraft({ phone, data, step: "pending_supervisor" });
    await resetChatbotSession(supabase, phone, "keepFlow");

    return {
      handled: true,
      replyMessage:
        "Recebemos os seus documentos e informações! 💙 Tivemos um contratempo para concluir o pedido de agendamento por aqui, " +
        "mas a nossa equipe já tem tudo em mãos e entrará em contato em breve para seguir com a avaliação.",
    };
  }

  data.request_id = reqData.id;

  // A solicitação desta criança já está na fila do supervisor; antes de encerrar, pergunta se há irmão
  // (mesmo responsável, mesmo WhatsApp) para cadastrar com os próprios documentos.
  await persistStep(supabase, phone, "awaiting_another_child", data);
  return { handled: true, replyMessage: `Tudo certo com *${data.child_name}*! 🎉\n\n${ANOTHER_CHILD_QUESTION}` };
}

const ANOTHER_CHILD_QUESTION = "Tem *outro filho(a)* para cadastrar também? Responda *SIM* ou *NÃO*.";

/** Mensagem de encerramento, depois da última criança. */
function closingMessage(data: Record<string, unknown>): string {
  if (Number(data.sibling_index) > 0) {
    return (
      "Tudo certo! 🎉 Recebemos o cadastro de *todas as crianças*. " +
      "Assim que a supervisão validar, enviamos os horários por aqui. O prazo depende da autorização do plano de saúde, quando houver. 💙"
    );
  }
  return data.is_private === true
    ? "Tudo certo! 🎉 Recebemos o pedido de avaliação *particular*. " +
        "Assim que a supervisão validar, enviamos os horários por aqui para você escolher. 🧩💙"
    : CONVENIO_DOCS_RECEIVED_MESSAGE;
}

/** Dados que o irmão herda: responsável e plano. O resto (criança, terapias, documentos) recomeça do zero. */
const SIBLING_KEPT_KEYS = ["started_at", "guardian_name", "guardian_cpf", "guardian_email", "is_private", "insurer_id", "insurer_name"] as const;

/** Etapas desta máquina (já canônicas — ver `canonicalAnamnesisStep`). */
const OWN_STEPS = new Set([
  "awaiting_guardian_name",
  "legacy_identity",
  "awaiting_child_name",
  "awaiting_child_birth_date",
  "awaiting_plan",
  "awaiting_therapies",
  "awaiting_documents",
  "awaiting_laudo",
  "awaiting_carteirinha",
  "awaiting_carteirinha_verso",
  "awaiting_documento_identidade",
  "awaiting_card_number",
  "awaiting_another_child",
  "pending_supervisor",
  "awaiting_slot_selection",
]);

/** Etapas em que o lead ainda está respondendo (PARAR zera; depois delas a requisição já existe). */
const AFTER_SUBMISSION_STEPS = new Set(["awaiting_another_child", "pending_supervisor", "awaiting_slot_selection"]);

const HUMAN_HANDOFF_REPLY = "Certo! 💙 Chamei a nossa equipe, que continua o atendimento por aqui em horário comercial.";

const ORIENTATION_ACCEPT_REPLY =
  "Combinado! 💙 Chamei a nossa equipe para marcar a sua *conversa de orientação gratuita*. Ela continua o atendimento por aqui em horário comercial.";

const GUARDIAN_NAME_QUESTION = "Qual o seu *nome completo* (responsável)?\n\n_Para voltar ao menu, responda VOLTAR._";

const CHILD_NAME_QUESTION = "Qual o *nome completo da criança ou adolescente* que fará a avaliação?";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadActiveInsurers(supabase: any): Promise<PlanOption[]> {
  const { data } = await supabase
    .from("insurers")
    .select("id, name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("active", true)
    .order("name");
  return ((data ?? []) as PlanOption[]).filter((i) => normalizeText(i.name) !== "particular");
}

/**
 * Plano que o sistema já identificou nesta conversa (FAQ bot ou resposta
 * anterior). Só vale se ainda for um convênio ativo — o "Particular" nunca
 * entra na lista, então não bloqueia a si mesmo.
 */
async function findKnownInsurer(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  conversationId: string | null | undefined,
  insurers: PlanOption[],
): Promise<PlanOption | null> {
  let insurerId: string | null = data.is_private === true ? null : (data.insurer_id ?? null);
  if (!insurerId && conversationId) {
    const { data: conv } = await supabase
      .from("twilio_conversations")
      .select("insurer_id, patient_id")
      .eq("id", conversationId)
      .maybeSingle();
    insurerId = conv?.insurer_id ?? null;
    // Já é paciente: vale o plano do cadastro.
    if (!insurerId && conv?.patient_id) {
      const { data: insurance } = await supabase
        .from("patient_insurance")
        .select("insurer_id")
        .eq("patient_id", conv.patient_id)
        .not("is_private", "is", true)
        .not("insurer_id", "is", null)
        .limit(1)
        .maybeSingle();
      insurerId = insurance?.insurer_id ?? null;
    }
  }
  return insurers.find((i) => i.id === insurerId) ?? null;
}

function insurerList(insurers: PlanOption[]): string {
  return insurers.length > 0 ? insurers.map((i) => `*${i.name}*`).join(", ") : "nossos convênios parceiros";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadActiveTherapies(supabase: any): Promise<TherapyOption[]> {
  const { data } = await supabase
    .from("specialties")
    .select("value, label")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("active", true)
    .in("value", [...BOT_THERAPY_VALUES])
    // `value` desempata: com empate em sort_order a ordem mudaria entre a
    // pergunta e a leitura da resposta, e o número digitado viraria outra terapia.
    .order("sort_order")
    .order("value");
  return (data ?? []) as TherapyOption[];
}

function therapiesQuestion(childName: string | undefined, options: TherapyOption[]): string {
  const list = options.map((t, i) => `${i + 1}. *${t.label}*`).join("\n");
  return (
    `Quais terapias vocês procuram para ${childName || "a criança"}? Pode responder mais de uma ` +
    `(ex.: *1 e 3*).\n\n${list}\n\nSe ainda não souber, responda *NÃO SEI* que a equipe orienta na avaliação.`
  );
}

/** Pergunta as terapias; se o catálogo estiver vazio, pula direto para o próximo passo. */
async function askTherapies(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  prefix = "",
): Promise<AnamnesisStepResult> {
  const options = await loadActiveTherapies(supabase);
  if (options.length === 0) return afterTherapies(supabase, phone, data, prefix);
  await persistStep(supabase, phone, "awaiting_therapies", data);
  return { handled: true, replyMessage: prefix + therapiesQuestion(data.child_name, options) };
}

/** Depois das terapias: particular fecha a solicitação; convênio pede o laudo. */
async function afterTherapies(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  prefix = "",
): Promise<AnamnesisStepResult> {
  if (data.is_private === true) return finalizeAnamnesisRequest(supabase, phone, data);
  // Todos os documentos numa etapa só (antes eram 4 perguntas seguidas: laudo, carteirinha, verso, RG,
  // cada uma com a sua confirmação): o responsável manda tudo e responde PRONTO.
  data.docs_started_at = new Date().toISOString();
  delete data.docs_ack_sent;
  await persistStep(supabase, phone, "awaiting_documents", data);
  return {
    handled: true,
    replyMessage:
      prefix +
      `Agora os documentos de ${data.child_name}. Pode mandar tudo por aqui, em foto ou PDF:\n\n` +
      "• *Laudo* (ou pedido médico com CID)\n" +
      "• *Carteirinha* do plano (frente e verso)\n" +
      "• *RG ou CNH* do responsável\n\n" +
      "A guia autorizada é opcional. Quando terminar, responda *PRONTO*. " +
      LAUDO_QUESTION_SUFFIX,
  };
}

const DOCUMENTS_FIRST_ACK =
  "Recebido! 📄 Pode mandar os outros arquivos por aqui. Quando terminar, responda *PRONTO*.";

/**
 * Arquivos que o responsável mandou na etapa de documentos, em ordem de chegada, com a categoria
 * que a IA já deu a cada um. Lidos do banco (não de `collected_data`): várias fotos chegam quase
 * juntas e cada webhook reescreveria a lista do outro.
 */
async function loadStepDocuments(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
): Promise<{ pointer: string; category: string | null }[]> {
  if (!data.lead_patient_id) return [];
  let query = supabase
    .from("documents")
    .select("storage_path, category, uploaded_at")
    .eq("patient_id", data.lead_patient_id)
    .eq("source", "whatsapp")
    .order("uploaded_at", { ascending: true })
    .limit(20);
  if (data.docs_started_at) {
    // 30 min de folga: o arquivo que o bot "adotou" de um envio logo antes do AGENDAR também vale.
    query = query.gte("uploaded_at", new Date(Date.parse(data.docs_started_at) - 30 * 60 * 1000).toISOString());
  }
  const { data: docs } = await query;
  return ((docs ?? []) as { storage_path: string; category: string | null }[]).map((d) => ({
    pointer: buildStoragePointer(d.storage_path),
    category: d.category,
  }));
}

const LAUDO_QUESTION_SUFFIX = "Se ainda não tiver, responda *NÃO TENHO*.";

/**
 * Abre o fluxo AGENDAR para um telefone (cria a sessão se ainda não existir) e
 * devolve a primeira pergunta: qual é o plano. O plano vem antes dos nomes porque
 * decide o caminho (IASEP com agenda fechada, plano não atendido, particular).
 * Usado pela palavra AGENDAR e pela opção "Plano de saúde" do menu inicial.
 */
export async function startAnamnesisFlow(rawPhone: string, conversationId?: string | null): Promise<string> {
  const phone = formatE164Phone(rawPhone);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as any;
  await supabase.from("chatbot_sessions").upsert(
    {
      phone_number: phone,
      current_step: "awaiting_plan",
      collected_data: { started_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number" },
  );
  const insurers = await loadActiveInsurers(supabase);
  return planQuestion(insurers, await findKnownInsurer(supabase, {}, conversationId, insurers));
}

/** Depois do plano: a primeira pergunta ainda sem resposta (quem já deu os nomes segue para as terapias). */
async function askAfterPlan(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  phone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
  prefix = "",
): Promise<AnamnesisStepResult> {
  if (!data.guardian_name) {
    await persistStep(supabase, phone, "awaiting_guardian_name", data);
    const documentsIntro = data.is_private
      ? ""
      : "Para pedir a autorização da guia, vou precisar de alguns dados e de fotos do laudo (ou pedido médico), da carteirinha e do RG ou CNH do responsável. 🧩\n\n";
    return { handled: true, replyMessage: prefix + documentsIntro + GUARDIAN_NAME_QUESTION };
  }
  if (!data.child_name) {
    await persistStep(supabase, phone, "awaiting_child_name", data);
    return { handled: true, replyMessage: prefix + CHILD_NAME_QUESTION };
  }
  if (!data.child_birth_date) {
    await persistStep(supabase, phone, "awaiting_child_birth_date", data);
    return { handled: true, replyMessage: prefix + birthDateQuestion(data.child_name) };
  }
  return askTherapies(supabase, phone, data, prefix);
}

const birthDateQuestion = (childName: string) => `Qual a *data de nascimento* de ${childName}? (DD/MM/AAAA)`;

/**
 * Processador principal da máquina de estados de agendamento de Anamnese via WhatsApp.
 *
 * Fluxo enxuto (auditoria out/2026; plano primeiro desde 29/12/2026): qual plano →
 * nome do responsável → criança → nascimento → terapias → documentos. CPF, e-mail e número do cartão
 * deixaram de ser digitados: a IA lê dos documentos (enrichLeadFromDocuments) e
 * o número só é perguntado se a leitura não achar. PARAR/ATENDENTE funcionam em
 * qualquer etapa.
 */
export async function processAnamnesisChatbotStep(params: TwilioIncomingParams): Promise<AnamnesisStepResult> {
  const phone = formatE164Phone(params.from);
  const rawBody = params.body || "";
  const hasMedia = collectMediaItems(params).length > 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createAdminClient() as any;

  let { data: session } = await supabase
    .from("chatbot_sessions")
    .select("*")
    .eq("phone_number", phone)
    .single();

  if (!session) {
    const { data: newSession } = await supabase
      .from("chatbot_sessions")
      .insert({
        phone_number: phone,
        current_step: "idle",
        collected_data: {},
      })
      .select("*")
      .single();

    session = newSession;
  }

  const storedStep: string = session?.current_step || "idle";
  const currentStep = canonicalAnamnesisStep(storedStep);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (session?.collected_data as Record<string, any>) || {};

  // 2. Início do fluxo. `completed` (avaliação já marcada) também aceita um
  // novo AGENDAR — antes ficava preso e o FAQ mandava responder AGENDAR em loop.
  if (currentStep === "idle" || currentStep === "completed") {
    // ATENDENTE fora do fluxo também chama a equipe sem depender da IA (o
    // Gemini falha em ~12% das chamadas e o pedido caía no fallback).
    if (parseExitCommand(rawBody) === "human") {
      return { handled: true, escalate: true, replyMessage: HUMAN_HANDOFF_REPLY };
    }
    // Só a palavra AGENDAR avulsa abre o fluxo. Frase livre ("Quero agendar uma
    // avaliação (vim pelo site)") segue para o menu inicial, que é a porta de
    // entrada de qualquer contato.
    if (!isBareAgendarCommand(rawBody)) return { handled: false, replyMessage: "" };

    // Sem "Olá/Boas-vindas": quem digita AGENDAR já recebeu a saudação.
    const question = await startAnamnesisFlow(phone, params.conversationId);
    return { handled: true, replyMessage: `Vamos agendar a avaliação! 🧩\n\n${question}\n\n_Para voltar ao menu, responda VOLTAR._` };
  }

  // Etapas de outros bots (pré-anamnese, faltas, convênio) não são daqui.
  if (!OWN_STEPS.has(currentStep)) return { handled: false, replyMessage: "" };

  // 3. Saída do fluxo em qualquer etapa.
  // Frase solta também vale ("queria falar com alguém sobre a guia"): só a mensagem inteira
  // curta era reconhecida e o resto virava "resposta inválida" à pergunta da etapa.
  const hasAttachment = Boolean(params.media?.length || params.mediaUrl0);
  const exit = parseExitCommand(rawBody) ?? (!hasAttachment && detectHumanRequest(rawBody) ? "human" : null);
  const collecting = !AFTER_SUBMISSION_STEPS.has(currentStep);
  if (exit === "human") {
    if (collecting) {
      await syncBotDraft({ phone, data, step: storedStep });
      await resetChatbotSession(supabase, phone, "keepFlow");
    }
    return {
      handled: true,
      escalate: true,
      replyMessage: HUMAN_HANDOFF_REPLY,
      resume: collecting
        ? buildResumeSnapshot(
            { current_step: currentStep, flow: session?.flow ?? null, lead_id: session?.lead_id ?? null, collected_data: data },
            new Date().toISOString(),
          )
        : null,
    };
  }
  if (exit === "back" && collecting) {
    await syncBotDraft({ phone, data, step: storedStep });
    await resetChatbotSession(supabase, phone, "keepFlow");
    // Import dinâmico: lib/welcome-menu.ts importa este arquivo (ciclo).
    const { sendMainMenu } = await import("./welcome-menu");
    const menu = await sendMainMenu({ phone, conversationId: params.conversationId ?? null });
    return { handled: true, replyMessage: menu.replyMessage };
  }
  if (exit === "stop" && collecting) {
    await syncBotDraft({ phone, data, step: storedStep });
    await resetChatbotSession(supabase, phone, "keepFlow");
    return {
      handled: true,
      replyMessage: "Tudo bem, paramos por aqui. 💙 Quando quiser retomar, é só responder *AGENDAR*.",
    };
  }

  // 4. Nome do responsável (nome completo, com sobrenome — sem isso o
  // lead/responsável não pode ser criado).
  if (currentStep === "awaiting_guardian_name") {
    const guardianName = parseFullNameAnswer(rawBody, normalizeFullName);
    if (!guardianName) {
      return { handled: true, replyMessage: "Preciso do seu nome completo, com sobrenome:" };
    }

    data.guardian_name = guardianName;
    await persistStep(supabase, phone, "awaiting_child_name", data);
    return { handled: true, replyMessage: `Obrigado, *${guardianName}*! 💙\n\n${CHILD_NAME_QUESTION}` };
  }

  // 4b. Quem parou no fluxo antigo respondendo CPF ou e-mail: aproveita a
  // resposta se vier válida e segue (esses dados agora vêm dos documentos).
  if (currentStep === "legacy_identity") {
    if (storedStep === "awaiting_guardian_cpf" && cleanCPF(rawBody).length === 11) data.guardian_cpf = cleanCPF(rawBody);
    if (storedStep === "awaiting_guardian_email") {
      const email = normalizeEmail(rawBody);
      if (email) data.guardian_email = email;
    }
    delete data.guardian_email_asked_again;
    await persistStep(supabase, phone, "awaiting_child_name", data);
    return { handled: true, replyMessage: `Anotado! ✅\n\n${CHILD_NAME_QUESTION}` };
  }

  if (currentStep === "awaiting_child_name") {
    const childName = parseFullNameAnswer(rawBody, normalizeFullName);
    if (!childName) {
      return {
        handled: true,
        replyMessage: "Preciso do nome completo da criança ou adolescente, com sobrenome:",
      };
    }

    data.child_name = childName;
    await persistStep(supabase, phone, "awaiting_child_birth_date", data);
    return { handled: true, replyMessage: birthDateQuestion(childName) };
  }

  if (currentStep === "awaiting_child_birth_date") {
    const isoDate = parseBrazilianDate(rawBody);
    if (!isoDate) {
      return { handled: true, replyMessage: "Data inválida. Informe no formato DD/MM/AAAA (ex: 15/03/2018):" };
    }

    data.child_birth_date = isoDate;
    // Plano já respondido no começo. O irmão herda o plano do primeiro, mas pode ter outro: para ele, confirma.
    const insurers = await loadActiveInsurers(supabase);
    const planAnswered = data.is_private === true || insurers.some((i) => i.id === data.insurer_id);
    if (planAnswered && !data.sibling_index) return askTherapies(supabase, phone, data, "Anotado! 🧩\n\n");
    await persistStep(supabase, phone, "awaiting_plan", data);
    const known = await findKnownInsurer(supabase, data, params.conversationId ?? undefined, insurers);
    return {
      handled: true,
      replyMessage: `Anotado! 🧩 ${planQuestion(insurers, known)}`,
    };
  }

  // 5c. Qual plano. Antes era só "CONVÊNIO ou PARTICULAR": o plano nunca era
  // perguntado e quem tinha um plano não atendido mandava todos os documentos
  // à toa. Particular não tem laudo, carteirinha nem número de cartão.
  if (currentStep === "awaiting_plan") {
    const insurers = await loadActiveInsurers(supabase);
    const known = await findKnownInsurer(supabase, data, params.conversationId ?? undefined, insurers);

    // Aceitou o convite da conversa de orientação (plano não atendido): a recepção assume.
    if (data.orientation_offered && isOrientationAccept(rawBody)) {
      await syncBotDraft({ phone, data, step: storedStep });
      await resetChatbotSession(supabase, phone, "keepFlow");
      return { handled: true, escalate: true, replyMessage: ORIENTATION_ACCEPT_REPLY };
    }

    const answer = parsePlanAnswer(rawBody, insurers, known);

    if (answer.kind === "particular") {
      delete data.orientation_offered;
      data.is_private = true;
      return askAfterPlan(supabase, phone, data);
    }

    // Sem plano: abre o menu Particular (como funciona, valores, agendar), sem presumir que a pessoa já quer marcar.
    if (answer.kind === "no_plan") {
      await syncBotDraft({ phone, data, step: storedStep });
      await resetChatbotSession(supabase, phone, "keepFlow");
      const { sendParticularMenu } = await import("./welcome-menu");
      const menu = await sendParticularMenu({ phone, conversationId: params.conversationId ?? null });
      return { handled: true, replyMessage: menu.replyMessage, intent: menu.intent };
    }

    if (answer.kind === "other") {
      return { handled: true, replyMessage: "Qual é o *nome do plano*? Escreva por aqui que eu verifico. 💙" };
    }

    // Paciente de plano não vira particular por comando: a troca passa pela equipe.
    if (answer.kind === "particular_blocked") {
      return {
        handled: true,
        replyMessage:
          `Já identificamos que o atendimento é pelo plano *${answer.known.name}*, então não conseguimos seguir como particular por aqui. 💙\n\n` +
          `Responda *${answer.known.name}* para continuar. Para voltar ao menu, responda *VOLTAR*.`,
      };
    }

    if (answer.kind === "insurer") {
      delete data.orientation_offered;
      data.is_private = false;
      data.insurer_id = answer.id;
      data.insurer_name = answer.name;
      if (params.conversationId) {
        await supabase.from("twilio_conversations").update({ insurer_id: answer.id }).eq("id", params.conversationId);
      }
      // Agenda do IASEP fechada: aviso e lista de espera em vez da coleta. O roteador já avisa quem
      // escreve "IASEP"; aqui chega quem escolheu pelo número ou já tinha recebido o aviso antes.
      if (isIasepInsurerName(answer.name) && isIasepNoticeActive(new Date())) {
        await syncBotDraft({ phone, data, step: storedStep });
        await resetChatbotSession(supabase, phone, "keepFlow");
        return { handled: true, replyMessage: IASEP_NOTICE_REPLY, intent: IASEP_NOTICE_INTENT };
      }
      return askAfterPlan(supabase, phone, data, `Perfeito, atendemos *${answer.name}*! 💙\n\n`);
    }

    if (answer.kind === "not_served") {
      // Plano que não atendemos: convida para a conversa de orientação gratuita (sem citar valores nem reembolso).
      data.orientation_offered = true;
      await persistStep(supabase, phone, "awaiting_plan", data);
      return {
        handled: true,
        replyMessage:
          `Hoje não atendemos o plano *${answer.typed}* diretamente, mas existem possibilidades que podemos avaliar com você. 💙\n\n` +
          "Não deixe o atendimento do seu filho ou da sua filha esperando: venha para uma *conversa de orientação gratuita* com a nossa equipe, aqui na clínica, e saiba mais.\n\n" +
          `Para marcar, responda *QUERO*. Se o plano for outro, responda o nome dele (atendemos ${insurerList(insurers)}). ` +
          (known ? "" : "Para seguir pelo particular, responda *PARTICULAR*. ") +
          "Para voltar ao menu, responda *VOLTAR*.",
      };
    }

    return {
      handled: true,
      replyMessage: `Para seguir, preciso saber qual é o plano. 💙\n\n${planOptionsText(insurers)}`,
    };
  }

  // 5.5. Terapias desejadas (etapa fixa, sem IA). Duas respostas ilegíveis não
  // travam o lead: o texto livre vai para a recepção conferir.
  if (currentStep === "awaiting_therapies") {
    const options = await loadActiveTherapies(supabase);
    const answer = parseTherapiesAnswer(rawBody, options);

    if (answer.kind === "invalid" && options.length > 0 && !data.therapies_reasked) {
      data.therapies_reasked = true;
      await persistStep(supabase, phone, "awaiting_therapies", data);
      return {
        handled: true,
        replyMessage: `Não consegui identificar a terapia. 💙 Responda com o número da lista (ex.: *1 e 2*) ou *NÃO SEI*.\n\n${therapiesQuestion(data.child_name, options)}`,
      };
    }

    if (answer.kind === "therapies") {
      data.therapies = answer.values;
      data.therapies_labels = answer.labels;
    } else if (answer.kind === "invalid" && rawBody.trim()) {
      data.therapies_text = rawBody.trim().slice(0, 200);
    }
    delete data.therapies_reasked;
    return afterTherapies(supabase, phone, data);
  }

  // 6. Todos os documentos de uma vez (laudo, carteirinha e RG/CNH), encerrados por PRONTO. Só o
  // primeiro arquivo recebe resposta — os seguintes entram em silêncio (cada resposta é uma
  // mensagem cobrada) e o PRONTO fecha a etapa. Os arquivos entram como "outro": a IA reclassifica
  // em segundo plano e, no PRONTO, cada um vai para o campo certo da solicitação.
  if (currentStep === "awaiting_documents") {
    if (hasMedia) {
      const saved = await saveStepMedia(
        params,
        phone,
        data,
        "outro",
        "Não consegui abrir o arquivo. Envie a foto ou PDF novamente.",
      );
      if (!saved.ok) return { handled: true, replyMessage: saved.reply };

      const firstAck = !data.docs_ack_sent;
      data.docs_ack_sent = true;
      await persistStep(supabase, phone, "awaiting_documents", data);
      return {
        handled: true,
        replyMessage: firstAck ? `${DOCUMENTS_FIRST_ACK}${saved.note}` : saved.note.trim(),
      };
    }

    const docs = await loadStepDocuments(supabase, data);
    const noDocument = isNoDocumentAnswer(rawBody);

    if (isDoneAnswer(rawBody) || (noDocument && docs.length > 0)) {
      if (docs.length === 0) {
        return {
          handled: true,
          replyMessage: "Ainda não recebi nenhum arquivo. 📄 Envie a foto ou PDF do laudo, da carteirinha e do RG ou CNH e depois responda *PRONTO*.",
        };
      }

      const slots = assignDocumentSlots(docs);
      data.laudo_pdf_url = slots.laudo;
      data.has_laudo = Boolean(slots.laudo);
      data.guia_pdf_url = slots.guia;
      data.carteirinha_frente_url = slots.carteirinha_frente;
      data.carteirinha_verso_url = slots.carteirinha_verso;
      if (slots.documento_identidade) data.documento_identidade_url = slots.documento_identidade;
      else data.rg_pending = true;
      return finishOrAskCardNumber(supabase, phone, data, "Documentos recebidos! ✅");
    }

    if (noDocument) {
      // Sem laudo e sem nenhum arquivo: mesmo desfecho da etapa antiga do laudo.
      data.has_laudo = false;
      await syncBotDraft({ phone, data, step: storedStep });
      await resetChatbotSession(supabase, phone, "keepFlow");
      return {
        handled: true,
        replyMessage:
          "Entendido! 💙 Pelo plano, precisamos do *laudo* ou *pedido médico* (com CID) para pedir a autorização.\n\n" +
          "Quando tiver o documento, é só responder *AGENDAR* por aqui.",
      };
    }

    return {
      handled: true,
      replyMessage:
        docs.length > 0
          ? "Pode mandar os outros arquivos ou, se já enviou tudo, responda *PRONTO*. 📄"
          : "Envie a foto ou PDF do *laudo*, da *carteirinha* e do *RG ou CNH*. Quando terminar, responda *PRONTO* (ou *NÃO TENHO* se ainda não tiver o laudo).",
    };
  }

  // 6. Laudo: um passo só (antes: "tem laudo? SIM/NÃO" + "envie o laudo").
  if (currentStep === "awaiting_laudo") {
    if (hasMedia) {
      const saved = await saveStepMedia(
        params,
        phone,
        data,
        "laudo",
        "Não consegui abrir o arquivo. Envie a foto ou PDF do laudo novamente.",
      );
      if (!saved.ok) return { handled: true, replyMessage: saved.reply };

      data.laudo_pdf_url = saved.pointers[0];
      data.has_laudo = true;
      await persistStep(supabase, phone, "awaiting_carteirinha", data);
      return {
        handled: true,
        replyMessage:
          "Laudo recebido! ✅\n\n" +
          "Agora envie a *carteirinha do plano* — frente e verso (2 fotos) ou um PDF. " +
          "A guia autorizada não é obrigatória: se não tiver, a clínica pede a autorização." +
          saved.note,
      };
    }

    if (isNoDocumentAnswer(rawBody)) {
      // A sessão é zerada, mas o rascunho da fila de Pendências guarda tudo (e
      // o "não tenho laudo") para a recepção acompanhar.
      data.has_laudo = false;
      await syncBotDraft({ phone, data, step: storedStep });
      await resetChatbotSession(supabase, phone, "keepFlow");
      return {
        handled: true,
        replyMessage:
          "Entendido! 💙 Pelo plano, precisamos do *laudo* ou *pedido médico* (com CID) para pedir a autorização.\n\n" +
          "Quando tiver o documento, é só responder *AGENDAR* por aqui.",
      };
    }

    if (parseYesNo(rawBody) === "yes") {
      return { handled: true, replyMessage: "Ótimo! 📄 Envie a foto ou PDF do *laudo* por aqui." };
    }

    return {
      handled: true,
      replyMessage: "Para seguir, envie a *foto ou PDF do laudo* (ou responda *NÃO TENHO*).",
    };
  }

  // 7. Carteirinha (frente e verso numa mensagem só, ou PDF). Quem parou na
  // etapa antiga da guia ainda pode mandá-la: entra como guia e seguimos.
  if (currentStep === "awaiting_carteirinha") {
    if (!hasMedia) {
      return {
        handled: true,
        replyMessage: "Envie a foto da *carteirinha do plano* (frente e verso) ou um PDF com as duas páginas.",
      };
    }

    if (storedStep === "awaiting_guia_pdf") {
      const savedGuia = await saveStepMedia(params, phone, data, "guia", "Não consegui abrir o arquivo. Envie a guia novamente.");
      if (!savedGuia.ok) return { handled: true, replyMessage: savedGuia.reply };
      data.guia_pdf_url = savedGuia.pointers[0];
      await persistStep(supabase, phone, "awaiting_carteirinha", data);
      return {
        handled: true,
        replyMessage: `Guia recebida! ✅\n\nAgora envie a *carteirinha do plano* — frente e verso (2 fotos) ou um PDF.${savedGuia.note}`,
      };
    }

    const saved = await saveStepMedia(
      params,
      phone,
      data,
      "carteirinha",
      "Não consegui abrir o arquivo. Envie a foto ou PDF da carteirinha novamente.",
    );
    if (!saved.ok) return { handled: true, replyMessage: saved.reply };

    // PDF único cobre frente e verso, e duas fotos na mesma mensagem já são
    // frente+verso — nesses casos não precisa pedir a segunda foto.
    const { front, back } = splitCardPointers(saved.pointers);
    data.carteirinha_frente_url = front;
    if (back) {
      data.carteirinha_verso_url = back;
      return askDocumentoIdentidade(supabase, phone, data, `Carteirinha recebida! ✅${saved.note}`);
    }

    await persistStep(supabase, phone, "awaiting_carteirinha_verso", data);
    return {
      handled: true,
      replyMessage: `Frente recebida! ✅ Agora envie o *verso* da carteirinha.${saved.note}`,
    };
  }

  // 7b. Verso da carteirinha (dispensável: "não tenho" segue só com a frente)
  if (currentStep === "awaiting_carteirinha_verso") {
    if (!hasMedia) {
      if (isNoDocumentAnswer(rawBody)) {
        return askDocumentoIdentidade(supabase, phone, data, "Tudo bem, seguimos só com a frente. 👍");
      }
      return { handled: true, replyMessage: "Envie a foto do *verso* da carteirinha (ou responda *NÃO TENHO*)." };
    }

    const saved = await saveStepMedia(
      params,
      phone,
      data,
      "carteirinha",
      "Não consegui abrir o arquivo. Envie a foto do verso da carteirinha novamente.",
    );
    if (!saved.ok) return { handled: true, replyMessage: saved.reply };

    data.carteirinha_verso_url = saved.pointers[0];
    return askDocumentoIdentidade(supabase, phone, data, `Verso recebido! ✅${saved.note}`);
  }

  // 8. RG/CNH do responsável. Era o maior ponto de abandono: a foto caía na
  // ingestão "a frio" (a etapa não estava em ANAMNESIS_AWAITING_ATTACHMENT_STEPS
  // de lib/twilio.ts) e todo texto seguinte recebia "Arquivo não identificado"
  // em loop. Agora: aproveita o documento que já chegou, aceita "envio depois"
  // e, na segunda resposta em texto, segue sem o RG (a recepção pede depois).
  if (currentStep === "awaiting_documento_identidade") {
    if (hasMedia) {
      const saved = await saveStepMedia(
        params,
        phone,
        data,
        "documento_identidade",
        "Não consegui abrir o arquivo. Envie a foto do RG ou CNH novamente.",
      );
      if (!saved.ok) return { handled: true, replyMessage: saved.reply };

      data.documento_identidade_url = saved.pointers[0];
      return finishOrAskCardNumber(supabase, phone, data, `Documento recebido! ✅${saved.note}`);
    }

    const alreadySent = await findUnclaimedLeadDocument(supabase, data);
    if (alreadySent) {
      data.documento_identidade_url = alreadySent;
      return finishOrAskCardNumber(supabase, phone, data, "Já recebemos o seu documento. ✅");
    }

    const attempts = Number(data.rg_text_replies ?? 0) + 1;
    if (isNoDocumentAnswer(rawBody) || attempts >= MAX_TEXT_REPLIES_FOR_DOCUMENT) {
      delete data.rg_text_replies;
      data.rg_pending = true;
      return finishOrAskCardNumber(supabase, phone, data, "Sem problema — a recepção pede o documento depois. 👍");
    }

    data.rg_text_replies = attempts;
    await persistStep(supabase, phone, "awaiting_documento_identidade", data);
    return {
      handled: true,
      replyMessage:
        "Preciso de uma *foto* do RG ou CNH do responsável. Se não estiver com ele agora, responda *ENVIO DEPOIS*.",
    };
  }

  // 9. Número do cartão — só chega aqui quando a IA não leu da carteirinha.
  if (currentStep === "awaiting_card_number") {
    // Só o número importa: aceita "0 123 456789 00-1" mas exige um mínimo de
    // caracteres alfanuméricos (carteirinhas variam de 8 a 20 dígitos/letras).
    const cardNumber = rawBody.replace(/[^A-Za-z0-9]/g, "");
    if (cardNumber.length < 6) {
      return {
        handled: true,
        replyMessage: "Não consegui identificar o número. Digite o *número do cartão* do plano, exatamente como está impresso:",
      };
    }

    data.card_number = cardNumber;
    return finalizeAnamnesisRequest(supabase, phone, data);
  }

  // 9b. "Tem outro filho(a)?": SIM recomeça na criança (responsável e plano herdados); NÃO encerra.
  if (currentStep === "awaiting_another_child") {
    const answer = hasMedia ? null : parseYesNo(rawBody);
    if (answer === null) return { handled: true, replyMessage: `Não entendi. 💙 ${ANOTHER_CHILD_QUESTION}` };
    if (answer === "no") {
      await persistStep(supabase, phone, "pending_supervisor", data);
      return { handled: true, replyMessage: closingMessage(data) };
    }
    const next: Record<string, unknown> = {
      sibling_index: (Number(data.sibling_index) || 0) + 1,
      sibling_request_ids: [...(Array.isArray(data.sibling_request_ids) ? data.sibling_request_ids : []), data.request_id].filter(Boolean),
    };
    for (const key of SIBLING_KEPT_KEYS) if (data[key] !== undefined) next[key] = data[key];
    await persistStep(supabase, phone, "awaiting_child_name", next);
    return { handled: true, replyMessage: `Vamos lá! 💙\n\n${CHILD_NAME_QUESTION}` };
  }

  // 10. Aguardando aprovação do supervisor. Antes TODA mensagem recebia o
  // mesmo texto e o lead não conseguia perguntar nada: agora só AGENDAR/SIM/NÃO
  // e afins recebem o status; perguntas seguem para o agente de FAQ.
  if (currentStep === "pending_supervisor") {
    const short = normalizeText(rawBody).split(/\s+/).filter(Boolean).length <= 3;
    if (isAgendarIntent(rawBody) || parseYesNo(rawBody) !== null || (short && !hasMedia && !rawBody.includes("?"))) {
      return { handled: true, replyMessage: PENDING_STATUS_MESSAGE };
    }
    return { handled: false, replyMessage: "" };
  }

  // 11. Escolha do slot de horário pelo responsável (pós-aprovação do supervisor)
  if (currentStep === "awaiting_slot_selection") {
    const slots = (data.available_slots as Array<{ index: number; label: string; starts_at: string; ends_at: string; therapist_id: string; room_id: string }>) || [];

    const choiceNum = parseInt(rawBody.trim(), 10);
    const selectedSlot = slots.find((s) => s.index === choiceNum);

    if (!choiceNum || !selectedSlot) {
      return {
        handled: true,
        replyMessage: "Opção inválida. Digite apenas o *número* do horário desejado (ex: 1, 2...).",
      };
    }

    // Executar RPC de agendamento atômico no banco com Lock Otimista
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: rpcResult, error: rpcErr } = await (supabase as any).rpc("book_anamnesis_slot_atomic", {
      p_request_id: data.request_id,
      p_therapist_id: selectedSlot.therapist_id,
      p_room_id: selectedSlot.room_id,
      p_starts_at: selectedSlot.starts_at,
      p_ends_at: selectedSlot.ends_at,
      p_discipline: "Avaliação Multifuncional / Anamnese",
    });

    const resObj = rpcResult as { success?: boolean; error?: string } | null;

    if (rpcErr || !resObj?.success) {
      const errReason = resObj?.error || rpcErr?.message || "Erro ao efetuar reserva.";

      return {
        handled: true,
        replyMessage: `⚠️ ${errReason}\n\nPor favor, escolha outro número de horário disponível.`,
      };
    }

    // Sessão concluída: `completed` aceita um novo AGENDAR (passo 2).
    await supabase
      .from("chatbot_sessions")
      .update({
        current_step: "completed",
        collected_data: { completed_at: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      })
      .eq("phone_number", phone);

    const formattedDate = new Date(selectedSlot.starts_at).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "full",
      timeStyle: "short",
    });

    return {
      handled: true,
      replyMessage:
        `✅ *AGENDAMENTO CONFIRMADO!*\n\n` +
        `👤 *Paciente:* ${data.child_name}\n` +
        `📅 *Data e Horário:* ${formattedDate}\n` +
        `📍 *Local:* FaçaAmigos - Sala de Anamnese\n\n` +
        "Aguardamos vocês! Traga os documentos originais no dia da consulta. 💙✨",
    };
  }

  return { handled: false, replyMessage: "" };
}
