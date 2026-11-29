import type { Supa } from "@/lib/supa";
import type { PendingQueueItem } from "./types";
import { DUE_MINUTES_BY_CATEGORY } from "./queue-config";

/**
 * Dá dono + prazo a cada item da fila (pending_queue_assignments, §9.1):
 * qualquer item sem assignment ganha um agora (assigned_to = plantonista
 * padrão, due_at = agora + DUE_MINUTES_BY_CATEGORY[categoria]); itens que já
 * têm assignment só carregam o que já existe. Roda a cada carregamento da
 * fila (mesmo desenho "calculada on-demand" do resto do arquivo) — o
 * `unique (clinic_id, item_id)` da tabela garante que chamadas concorrentes
 * não dupliquem assignment pro mesmo item.
 *
 * Muta e devolve os próprios itens (evita recriar os objetos e perder
 * qualquer campo extra que outra categoria tenha colocado neles).
 */
export async function attachQueueAssignments(
  supabase: Supa,
  clinicId: string,
  items: PendingQueueItem[],
): Promise<PendingQueueItem[]> {
  if (items.length === 0) return items;

  const { data: existing } = await supabase
    .from("pending_queue_assignments")
    .select("item_id, assigned_to, due_at, escalated_at, resolved_at, profiles(full_name)")
    .eq("clinic_id", clinicId)
    .in(
      "item_id",
      items.map((i) => i.id),
    );

  const existingByItemId = new Map((existing ?? []).map((row) => [row.item_id, row]));
  const missing = items.filter((item) => !existingByItemId.has(item.id));

  if (missing.length > 0) {
    // Regra de "plantão" documentada (§9.1 da tarefa): o sistema não tem
    // conceito de escala/plantão hoje, então o dono padrão de um item recém
    // detectado é, deterministicamente, o profile ativo mais antigo com
    // role='recepcao' — evita sortear um dono diferente a cada carregamento
    // de página enquanto ninguém reatribui manualmente.
    const { data: onDuty } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("clinic_id", clinicId)
      .eq("role", "recepcao")
      .eq("active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const now = Date.now();
    const inserts = missing.map((item) => ({
      clinic_id: clinicId,
      item_id: item.id,
      category: item.category,
      patient_id: item.patientId,
      assigned_to: onDuty?.id ?? null,
      due_at: new Date(now + DUE_MINUTES_BY_CATEGORY[item.category] * 60_000).toISOString(),
    }));

    // onConflict com ignoreDuplicates: se outra requisição concorrente já
    // inseriu o mesmo item_id entre a leitura acima e este insert, este
    // upsert não sobrescreve o assignment que já existe (não queremos
    // "resetar" due_at/assigned_to de um item que já tinha dono).
    const { data: inserted } = await supabase
      .from("pending_queue_assignments")
      .upsert(inserts, { onConflict: "clinic_id,item_id", ignoreDuplicates: true })
      .select("item_id, assigned_to, due_at, escalated_at, resolved_at, profiles(full_name)");

    for (const row of inserted ?? []) {
      existingByItemId.set(row.item_id, row);
    }
    // Se o upsert ignorou por já existir (corrida concorrente), o item ainda
    // não está em existingByItemId — os campos ficam null abaixo, o que é
    // seguro (próximo carregamento da página resolve).
  }

  const nowIso = new Date().toISOString();
  for (const item of items) {
    const row = existingByItemId.get(item.id);
    if (!row) continue;
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    item.assignedToId = row.assigned_to;
    item.assignedToName = profile?.full_name ?? null;
    item.dueAt = row.due_at;
    item.escalatedAt = row.escalated_at;
    item.overdue = !row.resolved_at && row.due_at < nowIso;
  }

  return items;
}
