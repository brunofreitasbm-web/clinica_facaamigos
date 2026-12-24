import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AtendimentoShell, type ChatbotAdminData } from "./atendimento-shell";
import { loadAtendimentoData } from "@/lib/atendimento/load-data";
import { resolveInitialConversationId } from "@/lib/atendimento/chat-deep-link-pure";
import { resolveMobileAtendimentoRedirect } from "@/lib/atendimento/mobile-device-pure";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ChatbotDashboardStats } from "./chatbot/dashboard-panel";
import type { DeliveryHistoryRow } from "./chatbot/chatbot-panel";
import type { UnansweredQuestionRow } from "./chatbot/faq-manager";

export const dynamic = "force-dynamic";

async function loadChatbotAdminData(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<ChatbotAdminData> {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [
    conversationsRes,
    messagesTodayRes,
    faqRes,
    kpisRes,
    unansweredRes,
    quickResponsesRes,
    templatesRes,
    deliveryRes,
    settingsRes,
  ] = await Promise.all([
    supabase.from("twilio_conversations").select("status, kind, escalation_reason"),
    supabase.from("messages").select("sender_type").gte("sent_at", todayStart.toISOString()),
    supabase
      .from("clinic_faq")
      .select("id, question, answer, keywords, category, active, audience")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("sort_order", { ascending: true }),
    supabase
      .from("metabase_chatbot_kpis_semanais")
      .select("*")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("semana", { ascending: false })
      .limit(2),
    supabase
      .from("metabase_chatbot_perguntas_sem_resposta")
      .select("message_id, sent_at, intent, pergunta")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("sent_at", { ascending: false })
      .limit(60),
    supabase
      .from("quick_responses")
      .select("id, shortcut, title, content_text")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("shortcut"),
    supabase
      .from("message_templates")
      .select("id, category, name, channel, body, meta_approved, active")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("created_at", { ascending: false }),
    supabase
      .from("messages")
      .select("id, body, channel, direction, delivery_status, sent_at, patients!inner(full_name, clinic_id)")
      .eq("patients.clinic_id", DEV_CLINIC_ID)
      .eq("direction", "outbound")
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(30),
    supabase
      .from("chatbot_settings")
      .select("bot_enabled, daily_reply_limit, greeting_fallback, bot_auto_resume_hours, handoff_resume_minutes, pending_sla_minutes, agenda_status_note, particular_prices_image_url, welcome_menu_content_sid, particular_menu_content_sid, nav_back_content_sid, particular_actions_content_sid")
      .eq("clinic_id", DEV_CLINIC_ID)
      .maybeSingle(),
  ]);

  const conversations = conversationsRes.data ?? [];
  const conversationsByStatus = { open: 0, pending: 0, closed: 0 };
  const conversationsByKind = { patient: 0, lead: 0 };
  const escalationsByReason: Record<string, number> = {};
  for (const c of conversations) {
    if (c.status === "open" || c.status === "pending" || c.status === "closed") {
      conversationsByStatus[c.status] += 1;
    }
    if (c.kind === "lead") conversationsByKind.lead += 1;
    else conversationsByKind.patient += 1;
    if (c.escalation_reason) {
      escalationsByReason[c.escalation_reason] = (escalationsByReason[c.escalation_reason] ?? 0) + 1;
    }
  }

  const messagesTodayByType = { user: 0, bot: 0, agent: 0 };
  for (const m of messagesTodayRes.data ?? []) {
    if (m.sender_type === "user" || m.sender_type === "bot" || m.sender_type === "agent") {
      messagesTodayByType[m.sender_type] += 1;
    }
  }

  // As duas semanas mais recentes da view (atual, que pode estar em andamento, e a anterior).
  const kpiWeeks = kpisRes.data ?? [];
  const stats: ChatbotDashboardStats = {
    conversationsByStatus,
    conversationsByKind,
    messagesTodayByType,
    escalationsByReason,
    weekly: kpiWeeks[0] ?? null,
  };

  // Mesma pergunta repetida (ex.: 12 candidatos) vira uma linha com contagem.
  const unansweredByText = new Map<string, UnansweredQuestionRow>();
  for (const q of unansweredRes.data ?? []) {
    const text = (q.pergunta ?? "").trim();
    if (!text) continue;
    const key = text.toLowerCase().replace(/\s+/g, " ");
    const existing = unansweredByText.get(key);
    if (existing) existing.count += 1;
    else unansweredByText.set(key, { text, count: 1, lastAt: q.sent_at, intent: q.intent });
  }
  const unanswered = Array.from(unansweredByText.values()).sort((a, b) => b.count - a.count).slice(0, 25);

  const deliveryHistory: DeliveryHistoryRow[] = (deliveryRes.data ?? []).map((m) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row = m as any;
    const patient = Array.isArray(row.patients) ? row.patients[0] : row.patients;
    return {
      id: row.id,
      patientName: patient?.full_name ?? null,
      channel: row.channel,
      body: row.body,
      deliveryStatus: row.delivery_status,
      sentAt: row.sent_at,
    };
  });

  return {
    clinicId: DEV_CLINIC_ID,
    stats,
    faqs: (faqRes.data ?? []).map((r) => ({
      id: r.id,
      question: r.question,
      answer: r.answer,
      keywords: r.keywords ?? [],
      category: r.category,
      active: r.active,
      audience: r.audience === "lead" || r.audience === "paciente" ? r.audience : "ambos",
    })),
    unanswered,
    quickResponses: (quickResponsesRes.data ?? []).map((r) => ({
      id: r.id,
      shortcut: r.shortcut,
      title: r.title,
      contentText: r.content_text,
    })),
    templates: templatesRes.data ?? [],
    deliveryHistory,
    settings: {
      botEnabled: settingsRes.data?.bot_enabled ?? true,
      dailyReplyLimit: settingsRes.data?.daily_reply_limit ?? 20,
      greetingFallback: settingsRes.data?.greeting_fallback ?? null,
      botAutoResumeHours: settingsRes.data?.bot_auto_resume_hours ?? null,
      handoffResumeMinutes: settingsRes.data?.handoff_resume_minutes ?? 15,
      pendingSlaMinutes: settingsRes.data?.pending_sla_minutes ?? 30,
      agendaStatusNote: settingsRes.data?.agenda_status_note ?? null,
      particularPricesImageUrl: settingsRes.data?.particular_prices_image_url ?? null,
      menuContentSids: {
        welcome_menu_content_sid: settingsRes.data?.welcome_menu_content_sid ?? null,
        particular_menu_content_sid: settingsRes.data?.particular_menu_content_sid ?? null,
        nav_back_content_sid: settingsRes.data?.nav_back_content_sid ?? null,
        particular_actions_content_sid: settingsRes.data?.particular_actions_content_sid ?? null,
      },
    },
  };
}

export default async function AtendimentoPage({
  searchParams,
}: {
  // Link direto para uma conversa: ?c=<id> ou ?tel=<telefone> (usado por Autorizações e Pendências).
  // ?view=desktop mantém a versão desktop mesmo em celular.
  searchParams: Promise<{ c?: string | string[]; tel?: string | string[]; view?: string | string[] }>;
}) {
  const [params, reqHeaders] = await Promise.all([searchParams, headers()]);
  const mobileTarget = resolveMobileAtendimentoRedirect(
    {
      userAgent: reqHeaders.get("user-agent"),
      secChUaMobile: reqHeaders.get("sec-ch-ua-mobile"),
    },
    params,
  );
  if (mobileTarget) redirect(mobileTarget);

  const supabase = await createClient();
  const atendimentoData = loadAtendimentoData(supabase);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let canManageChatbot = false;
  if (user) {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    canManageChatbot = profile?.role === "supervisor" || profile?.role === "gestor";
  }

  // Sem await: os dados da aba Chatbot (inclui as views de KPI, lentas) chegam por streaming.
  const chatbotAdmin = canManageChatbot ? loadChatbotAdminData(supabase) : null;
  const { conversations, staffNames, insurerById, loadError, pendingSlaMinutes } = await atendimentoData;

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <AtendimentoShell
        initialConversations={conversations}
        chatbotAdmin={chatbotAdmin}
        currentUserId={user?.id ?? null}
        staffNames={staffNames}
        insurerById={insurerById}
        loadError={loadError}
        pendingSlaMinutes={pendingSlaMinutes}
        initialSelectedId={resolveInitialConversationId(conversations, params)}
      />
    </main>
  );
}
