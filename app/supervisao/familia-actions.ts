"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/require-staff";
import {
  groupFamilyThreads,
  isFamilyChatMessage,
  type FamilyThread,
  type ThreadMessage,
} from "@/lib/family-threads-pure";
import type { ActionResult } from "@/lib/action-result";

export type FamilyChatMessage = { id: string; direction: "inbound" | "outbound"; body: string; sentAt: string | null };
export type FamilyPatientHit = { id: string; name: string };

/** Teto de mensagens lidas para montar a lista (as mais recentes). */
const THREADS_WINDOW = 300;
const THREAD_LIMIT = 100;

/** Conversas do portal por criança: só mensagens diretas (enviadas e recebidas), não respondidas primeiro. */
export async function listFamilyThreads(): Promise<FamilyThread[]> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("messages")
    .select("patient_id, body, sent_at, direction, read_at, sender_type, template_key, patients(full_name)")
    .eq("channel", "portal")
    .is("template_key", null)
    .in("sender_type", ["user", "agent"])
    .not("patient_id", "is", null)
    .order("sent_at", { ascending: false })
    .limit(THREADS_WINDOW);
  return groupFamilyThreads((data ?? []) as ThreadMessage[]);
}

/** Quantas mensagens diretas da família ainda não foram tratadas (balão do botão). */
export async function countFamilyUnread(): Promise<number> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return 0;
  const supabase = await createClient();
  const { count } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("channel", "portal")
    .eq("direction", "inbound")
    .eq("sender_type", "user")
    .is("template_key", null)
    .not("patient_id", "is", null)
    .is("read_at", null);
  return count ?? 0;
}

export async function getFamilyThread(patientId: string): Promise<FamilyChatMessage[]> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("messages")
    .select("id, direction, body, sent_at, sender_type, template_key")
    .eq("patient_id", patientId)
    .eq("channel", "portal")
    .is("template_key", null)
    .in("sender_type", ["user", "agent"])
    .order("sent_at", { ascending: false })
    .limit(THREAD_LIMIT);
  return (data ?? [])
    .filter(isFamilyChatMessage)
    .reverse()
    .map((m) => ({ id: m.id, direction: m.direction as "inbound" | "outbound", body: m.body ?? "", sentAt: m.sent_at }));
}

/** Busca criança pelo nome para iniciar conversa/recado quando ela ainda não escreveu. */
export async function searchFamilyPatients(query: string): Promise<FamilyPatientHit[]> {
  const staff = await requireStaff(["supervisor"]);
  const q = query.trim().replace(/[%,()]/g, " ");
  if (!staff.ok || q.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("patients")
    .select("id, full_name")
    .ilike("full_name", `%${q}%`)
    .eq("status", "ativo")
    .order("full_name")
    .limit(8);
  return (data ?? []).map((p) => ({ id: p.id, name: p.full_name }));
}

/** Resposta da Supervisão: grava `outbound` e dá por tratadas as mensagens pendentes da criança. */
export async function sendFamilyMessage(patientId: string, body: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const text = body.trim();
  if (!text) return { success: false, error: "Escreva uma mensagem antes de enviar." };

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("messages")
    .select("guardian_id")
    .eq("patient_id", patientId)
    .eq("channel", "portal")
    .is("template_key", null)
    .in("sender_type", ["user", "agent"])
    .not("guardian_id", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const now = new Date().toISOString();
  const { error } = await supabase.from("messages").insert({
    patient_id: patientId,
    guardian_id: last?.guardian_id ?? null,
    sender_type: "agent",
    channel: "portal",
    direction: "outbound",
    body: text,
    sent_at: now,
  });
  if (error) return { success: false, error: "Não foi possível enviar. Tente de novo." };

  await supabase
    .from("messages")
    .update({ read_at: now })
    .eq("patient_id", patientId)
    .eq("channel", "portal")
    .eq("direction", "inbound")
    .eq("sender_type", "user")
    .is("template_key", null)
    .is("read_at", null);

  revalidatePath("/familia");
  return { success: true };
}

/** "Marcar como resolvido" sem responder por escrito (ex.: resolvido por telefone). */
export async function resolveFamilyThread(patientId: string): Promise<ActionResult> {
  const staff = await requireStaff(["supervisor"]);
  if (!staff.ok) return { success: false, error: staff.error };
  const supabase = await createClient();
  const { error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("patient_id", patientId)
    .eq("channel", "portal")
    .eq("direction", "inbound")
    .eq("sender_type", "user")
    .is("template_key", null)
    .is("read_at", null);
  if (error) return { success: false, error: "Não foi possível marcar como resolvido." };
  return { success: true };
}
