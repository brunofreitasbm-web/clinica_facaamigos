import { revalidatePath } from "next/cache";
import type { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findOrCreateOpenWhatsappDraft } from "@/lib/registration-drafts-bot";
import { hasUsefulChatData, mergeChatIntoExtraction } from "@/lib/lead-pendencies";
import type { DocumentExtraction } from "@/lib/document-extraction";
import type { Json } from "@/lib/database.types";
import { OPEN_DRAFT_STATUSES } from "@/lib/status-sets";
import type { ExtractedLeadInfo, LeadDraftInfo } from "./lead-types";

/**
 * Grava o que a IA leu na conversa (nome, nascimento, responsável, e-mail,
 * queixa) no `extracted` do rascunho de pendências do telefone — sem isso o
 * dado ficava preso no formulário descartável do painel do Atendimento e a
 * recepção redigitava tudo de novo em "Conferir e cadastrar". Cria o
 * rascunho se o lead ainda não tem um (mesmo caminho do bot, ver
 * lib/registration-drafts-bot.ts), mas só quando há algo de fato extraído —
 * abrir uma conversa vazia não deve gerar item na fila de pendências.
 * Documento lido e resposta digitada no bot sempre vencem (mergeChatIntoExtraction
 * só preenche o que ainda está vazio); falha aqui nunca derruba a resposta ao painel.
 */
export async function persistChatExtractionToDraft(
  phone: string,
  existingDraftId: string | null,
  chat: ExtractedLeadInfo,
  contactName: string | null,
): Promise<void> {
  try {
    if (!hasUsefulChatData(chat, contactName)) return;

    const admin = createAdminClient();
    let draftId = existingDraftId;
    if (!draftId) {
      const draft = await findOrCreateOpenWhatsappDraft(admin, phone, { status: "extracted" });
      if (!draft) return;
      draftId = draft.id;
    }

    const { data: row } = await admin.from("registration_drafts").select("extracted").eq("id", draftId).maybeSingle();
    const merged = mergeChatIntoExtraction((row as { extracted: unknown } | null)?.extracted ?? null, chat);
    const { error } = await admin.from("registration_drafts").update({ extracted: merged as Json }).eq("id", draftId);
    if (error) console.error("[Lead] Falha ao gravar extração da conversa no rascunho:", error.message);
    else revalidatePath("/recepcao/pacientes/pendencias");
  } catch (err) {
    console.error("[Lead] Exceção ao gravar extração da conversa no rascunho:", err);
  }
}

const DRAFT_SELECT = "id, status, extracted";

type DraftRow = { id: string; status: string; extracted: unknown };
type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

async function reprocessDraftOnDemand<T extends DraftRow>(supabase: SupabaseServerClient, draft: T): Promise<T> {
  try {
    const { claimAndProcessDrafts } = await import("@/lib/registration-drafts-process");
    await claimAndProcessDrafts({ draftId: draft.id });
    const { data: reread } = await supabase
      .from("registration_drafts")
      .select(DRAFT_SELECT)
      .eq("id", draft.id)
      .maybeSingle();
    if (reread) return reread as unknown as T;
  } catch (e) {
    // Extração indisponível (sem GEMINI_API_KEY, cota, rede) não pode
    // esconder os arquivos: o painel segue e mostra os anexos mesmo assim.
    console.error("[lead] falha ao extrair pré-cadastro sob demanda:", e);
  }
  return draft;
}

/**
 * Pré-cadastro aberto do telefone + os arquivos dele.
 *
 * Se o rascunho ainda está `pending`/`failed`, dispara a extração aqui mesmo
 * antes de responder. O worker de fundo que deveria fazer isso (pg_cron →
 * /api/extractions/process) depende de `app.settings.app_url`/`cron_secret`
 * estarem configurados no banco; enquanto não estiverem, todo rascunho fica
 * parado em `pending` e o painel abre em branco. Rodar sob demanda aqui
 * torna a recepção independente desse worker.
 */
export async function loadOpenDraftForPhone(
  supabase: SupabaseServerClient,
  phoneNumber: string | null,
): Promise<{ info: LeadDraftInfo; extraction: DocumentExtraction | null } | null> {
  if (!phoneNumber) return null;

  const { data: found } = await supabase
    .from("registration_drafts")
    .select(DRAFT_SELECT)
    .eq("source_phone", phoneNumber)
    .in("status", OPEN_DRAFT_STATUSES)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!found) return null;

  const draft = found.status === "pending" || found.status === "failed" ? await reprocessDraftOnDemand(supabase, found) : found;

  const { data: files } = await supabase
    .from("registration_draft_files")
    .select("id, original_name, mime_type, detected_type")
    .eq("draft_id", draft.id)
    .order("created_at", { ascending: true });

  const extraction = (draft.extracted as DocumentExtraction | null) ?? null;

  return {
    info: {
      id: draft.id,
      status: draft.status,
      files: (files ?? []).map((f) => ({
        id: f.id,
        originalName: f.original_name,
        mimeType: f.mime_type,
        detectedType: f.detected_type,
      })),
      awaitingExtraction: !extraction,
    },
    extraction,
  };
}
