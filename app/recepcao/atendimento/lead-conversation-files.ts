const ATTACHMENT_MIMES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const MAX_ATTACHMENTS_FOR_EXTRACTION = 5;

/**
 * Baixa as mídias mais recentes da conversa e as envia numa única chamada
 * multimodal (mesmo motor do cadastro assistido por IA). Devolve null se não
 * há arquivo legível ou se a extração falhar — nunca um dado inventado.
 */
export async function extractFromConversationFiles(
  messages: { media_url: string | null; direction: string; body: string | null }[],
  transcript: string,
) {
  const urls = messages
    .flatMap((m) => (m.media_url ?? "").split(/[\s,]+/).filter((u) => /^https?:\/\//.test(u)))
    .slice(-MAX_ATTACHMENTS_FOR_EXTRACTION);
  if (urls.length === 0) return null;

  try {
    const { downloadTwilioMedia } = await import("@/lib/registration-drafts-ingest");
    const { extractRegistrationFromFiles } = await import("@/lib/document-extraction");

    const downloads = await Promise.all(urls.map((u) => downloadTwilioMedia(u)));
    const files = downloads
      .filter((d): d is NonNullable<typeof d> => d !== null && ATTACHMENT_MIMES.has(d.mime))
      .map((d, index) => ({ base64: d.buffer.toString("base64"), mimeType: d.mime, index }));
    if (files.length === 0) return null;

    const outcome = await extractRegistrationFromFiles(files, [], {
      guardianMessage: transcript.slice(-1500) || undefined,
    });
    return outcome.success ? outcome.result : null;
  } catch (e) {
    console.error("Erro ao extrair dados dos anexos da conversa:", e);
    return null;
  }
}
