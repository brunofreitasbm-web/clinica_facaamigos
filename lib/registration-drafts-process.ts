// lib/registration-drafts-process.ts
// Executa a extração de verdade (chamada ao Gemini) sobre um rascunho de
// "cadastro assistido por IA": baixa os arquivos do Storage, chama
// extractRegistrationFromFiles e normaliza o resultado. Reivindicação
// atômica via a função SQL `claim_registration_drafts` (migration
// 20260907000001) evita que duas execuções do cron processem o mesmo
// rascunho ao mesmo tempo. Usado por app/api/extractions/process/route.ts
// (cron, em lote), por app/recepcao/pre-cadastros/actions.ts (reprocessDraft,
// um rascunho específico) e, em segundo plano logo após o webhook do WhatsApp,
// por lib/whatsapp-cold-media.ts (extração imediata, sem esperar o cron).
// Toda extração bem-sucedida promove o rascunho a lead (promoteDraftToLead).
import { CLINIC_DOCUMENTS_BUCKET as DOCUMENTS_BUCKET } from "@/lib/file-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractRegistrationFromFiles, applyNormalization } from "@/lib/document-extraction";
import { promoteDraftToLead } from "@/lib/whatsapp-lead";
import { splitSiblingsFromDraft } from "@/lib/draft-split-db";
import { mergeBotCollectedIntoExtraction } from "@/lib/lead-pendencies";
import { applyManualOverrides } from "@/lib/draft-adjust-pure";
import type { Json } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

// Teto prático de payload inline pro Gemini (base64 de 25MB de arquivos vira
// ~33MB de JSON) — soma dos arquivos originais antes de virar base64.
const MAX_TOTAL_INLINE_BYTES = 18 * 1024 * 1024;

export type ProcessDraftOutcome = { draftId: string; status: "extracted" | "failed"; error?: string };

async function downloadFileAsBase64(
  admin: ReturnType<typeof createAdminClient>,
  storagePath: string,
): Promise<{ base64: string; sizeBytes: number } | null> {
  const { data, error } = await admin.storage.from(DOCUMENTS_BUCKET).download(storagePath);
  if (error || !data) {
    console.error(`[Registration Draft] Falha ao baixar ${storagePath}:`, error?.message);
    return null;
  }
  const buffer = Buffer.from(await data.arrayBuffer());
  return { base64: buffer.toString("base64"), sizeBytes: buffer.byteLength };
}

/**
 * Processa um rascunho já reivindicado (status='processing'). Sempre grava
 * um resultado final ('extracted' com o JSON normalizado, ou 'failed' com
 * `error`) — nunca deixa o rascunho preso em 'processing' nem fabrica um
 * resultado de sucesso quando a extração falhou.
 */
async function runExtractionForDraft(
  admin: ReturnType<typeof createAdminClient>,
  draft: { id: string; clinic_id: string; guardian_message: string | null },
): Promise<ProcessDraftOutcome> {
  const { data: files } = await admin
    .from("registration_draft_files")
    .select("id, storage_path, mime_type, size_bytes, detected_type")
    .eq("draft_id", draft.id)
    .order("created_at", { ascending: true });

  // O que o responsável digitou no bot de agendamento (bot_collected, migration
  // 20260921060000) — coluna ainda fora de database.types.ts, daí a leitura solta.
  const { data: botRow } = await (admin as unknown as SupabaseClient)
    .from("registration_drafts")
    .select("bot_collected, extracted")
    .eq("id", draft.id)
    .maybeSingle();
  const botCollected = (botRow as { bot_collected: unknown } | null)?.bot_collected ?? null;

  // Correções da recepção ("Ajustar cadastro"): valem por cima da leitura da IA e do bot, em toda releitura.
  // Leitura à parte e tolerante: sem a coluna (migration 20261114150000), nada é reaplicado e o resto segue igual.
  const { data: overrideRow, error: overrideError } = await (admin as unknown as SupabaseClient)
    .from("registration_drafts")
    .select("manual_overrides")
    .eq("id", draft.id)
    .maybeSingle();
  const manualOverrides = overrideError ? null : ((overrideRow as { manual_overrides: unknown } | null)?.manual_overrides ?? null);

  if (!files || files.length === 0) {
    // Rascunho criado pelo bot sem nenhum arquivo: não há o que a IA ler, mas os
    // dados digitados já bastam — vira "extraído" sem chamar o Gemini.
    if (botCollected) {
      const merged = applyManualOverrides(
        mergeBotCollectedIntoExtraction((botRow as { extracted: unknown }).extracted, botCollected),
        manualOverrides,
      );
      await admin
        .from("registration_drafts")
        .update({ status: "extracted", extracted: merged as Json, error: null, processed_at: new Date().toISOString() })
        .eq("id", draft.id);
      return { draftId: draft.id, status: "extracted" };
    }
    await admin.from("registration_drafts").update({ status: "failed", error: "Rascunho sem arquivos." }).eq("id", draft.id);
    return { draftId: draft.id, status: "failed", error: "Rascunho sem arquivos." };
  }

  // Corta os maiores arquivos se a soma passar do teto inline — melhor
  // extrair parcialmente (com aviso) do que falhar tudo.
  const sorted = [...files].sort((a, b) => (a.size_bytes ?? 0) - (b.size_bytes ?? 0));
  let runningTotal = 0;
  const included: typeof sorted = [];
  const skipped: typeof sorted = [];
  for (const f of sorted) {
    const size = f.size_bytes ?? 0;
    if (runningTotal + size > MAX_TOTAL_INLINE_BYTES && included.length > 0) {
      skipped.push(f);
      continue;
    }
    runningTotal += size;
    included.push(f);
  }

  const downloaded: { base64: string; mimeType: string; index: number }[] = [];
  for (let i = 0; i < included.length; i++) {
    const dl = await downloadFileAsBase64(admin, included[i].storage_path);
    if (!dl) {
      skipped.push(included[i]);
      continue;
    }
    downloaded.push({ base64: dl.base64, mimeType: included[i].mime_type, index: downloaded.length });
  }

  if (downloaded.length === 0) {
    const error = "Não foi possível baixar nenhum dos arquivos do rascunho.";
    await admin.from("registration_drafts").update({ status: "failed", error }).eq("id", draft.id);
    return { draftId: draft.id, status: "failed", error };
  }

  const { data: insurers } = await admin.from("insurers").select("id, name").eq("clinic_id", draft.clinic_id);

  const outcome = await extractRegistrationFromFiles(
    downloaded.map((d) => ({ base64: d.base64, mimeType: d.mimeType, index: d.index })),
    (insurers ?? []).map((i) => i.name),
    { guardianMessage: draft.guardian_message ?? undefined },
  );

  if (!outcome.success) {
    await admin.from("registration_drafts").update({ status: "failed", error: outcome.error }).eq("id", draft.id);
    return { draftId: draft.id, status: "failed", error: outcome.error };
  }

  const normalized = applyNormalization(outcome.result, insurers ?? []);
  if (skipped.length > 0) {
    normalized.warnings.push(
      `${skipped.length} arquivo(s) não foram enviados à IA (tamanho ou falha de download) — confira manualmente.`,
    );
  }

  // Resposta digitada no bot vence a leitura da IA; a correção da recepção vence as duas.
  const finalExtracted = applyManualOverrides(
    botCollected ? mergeBotCollectedIntoExtraction(normalized, botCollected) : normalized,
    manualOverrides,
  );

  await admin
    .from("registration_drafts")
    .update({
      status: "extracted",
      extracted: finalExtracted as Json,
      fields_confidence: normalized.confidence,
      warnings: normalized.warnings,
      model: outcome.model,
      error: null,
      processed_at: new Date().toISOString(),
    })
    .eq("id", draft.id);

  // Guarda o tipo de documento sugerido em cada arquivo, pra a UI de
  // validação já pré-selecionar a categoria. Arquivo que o bot já classificou
  // (a etapa em que foi enviado — laudo, guia, carteirinha) mantém o tipo.
  for (const doc of normalized.documents) {
    const file = included[doc.index];
    if (file && !file.detected_type) {
      await admin.from("registration_draft_files").update({ detected_type: doc.kind }).eq("id", file.id);
    }
  }

  await admin.from("audit_log").insert({
    table_name: "registration_drafts",
    row_id: draft.id,
    action: "draft_extracted",
    clinic_id: draft.clinic_id,
    after: { warnings: normalized.warnings.length, files: downloaded.length },
  });

  // Irmãos no mesmo envio: cada criança vira rascunho próprio antes da promoção
  // a lead — senão o paciente-lead sairia só com a primeira (lib/draft-split.ts).
  // Os arquivos seguem a numeração que a IA recebeu (`included`, em ordem de envio).
  const currentExtracted = finalExtracted as Json;
  await splitSiblingsFromDraft(
    admin,
    { id: draft.id, clinic_id: draft.clinic_id, extracted: currentExtracted },
    included.map((f) => ({ id: f.id, detectedType: f.detected_type })),
  );

  // Cadastro automático de lead: qualquer caminho que termina em "extracted"
  // (cron, reprocessamento, execução imediata) promove o rascunho do WhatsApp a
  // paciente-lead. Falha aqui não desfaz a extração — o rascunho segue na fila
  // da recepção e o botão "Reprocessar" tenta de novo.
  try {
    await promoteDraftToLead(draft.id);
  } catch (err) {
    console.error("[Registration Draft] Falha ao promover rascunho a lead:", err);
  }

  return { draftId: draft.id, status: "extracted" };
}

/**
 * Reivindica (via `claim_registration_drafts`) e processa até `limit`
 * rascunhos elegíveis, ou um `draftId` específico (reprocessamento manual —
 * ignora a janela de 90s/tentativas usada pelo cron). Chamado tanto pela
 * rota do cron quanto pela action "Reprocessar" da tela de validação.
 */
export async function claimAndProcessDrafts(opts: { limit?: number; draftId?: string } = {}): Promise<ProcessDraftOutcome[]> {
  const admin = createAdminClient();

  const { data: claimed, error } = await admin.rpc("claim_registration_drafts", {
    p_limit: opts.draftId ? 1 : (opts.limit ?? 3),
    p_draft_id: opts.draftId,
  });

  if (error) {
    console.error("[Registration Draft] Falha ao reivindicar rascunhos:", error.message);
    return [];
  }
  if (!claimed || claimed.length === 0) return [];

  const results: ProcessDraftOutcome[] = [];
  for (const draft of claimed) {
    results.push(
      await runExtractionForDraft(admin, {
        id: draft.id,
        clinic_id: draft.clinic_id,
        guardian_message: draft.guardian_message,
      }),
    );
  }
  return results;
}
