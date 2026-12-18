// lib/mural-broadcast-notify.ts
// Envia o e-mail de aviso das publicações do mural. As dependências entram por
// parâmetro (consulta, envio, gravação do resultado), então a regra roda em
// teste sem banco nem Brevo. A rota /api/mural-familia/publicar liga isto ao
// Supabase e ao lib/email.ts.
import { buildBroadcastEmail } from "./mural-broadcast-pure.ts";

export type PendingDelivery = {
  broadcastId: string;
  profileId: string;
  guardianName: string | null;
  email: string | null;
};

export type NotifyResult = { ok: true } | { ok: false; error: string };

export type NotifyDeps = {
  fetchPending: (limit: number) => Promise<PendingDelivery[]>;
  send: (message: { to: string; subject: string; html: string; text: string }) => Promise<{
    success: boolean;
    error?: string;
  }>;
  mark: (delivery: PendingDelivery, result: NotifyResult) => Promise<void>;
  portalUrl: string;
  limit?: number;
};

const DEFAULT_LIMIT = 200;
const BATCH_SIZE = 10;

/** Envia os avisos pendentes (até `limit`); cada resultado é gravado para reenvio das falhas. */
export async function notifyPendingDeliveries(deps: NotifyDeps): Promise<{ sent: number; failed: number }> {
  const limit = deps.limit ?? DEFAULT_LIMIT;
  const pending = (await deps.fetchPending(limit))
    .filter((p) => (p.email ?? "").trim() !== "")
    .slice(0, limit);

  let sent = 0;
  let failed = 0;

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (delivery): Promise<NotifyResult> => {
        const email = buildBroadcastEmail({ guardianName: delivery.guardianName, portalUrl: deps.portalUrl });
        try {
          const r = await deps.send({ to: (delivery.email as string).trim(), ...email });
          return r.success ? { ok: true } : { ok: false, error: r.error ?? "falha ao enviar" };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : "erro desconhecido ao enviar" };
        }
      }),
    );
    await Promise.all(batch.map((delivery, idx) => deps.mark(delivery, results[idx])));
    for (const r of results) {
      if (r.ok) sent += 1;
      else failed += 1;
    }
  }

  return { sent, failed };
}
