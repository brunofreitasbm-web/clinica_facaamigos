"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/require-staff";
import { listNpsRetroEligible, sendNpsRetroativo, type NpsRetroPreview, type NpsRetroSendResult } from "@/lib/nps-retroativo";

type Fail = { ok: false; error: string };

/** Prévia do disparo: quem recebe, quem fica de fora e se o envio está liberado. */
export async function previewNpsRetroativo(): Promise<({ ok: true } & NpsRetroPreview) | Fail> {
  const gate = await requireStaff(["gestor"]);
  if (!gate.ok) return { ok: false, error: gate.error };
  try {
    return { ok: true, ...(await listNpsRetroEligible()) };
  } catch (e) {
    console.error("[NPS Retroativo Preview Error]:", e);
    return { ok: false, error: "Não foi possível carregar a lista. Tente de novo." };
  }
}

/** Envia um lote (a tela chama em lotes pequenos, para mostrar o progresso). */
export async function sendNpsRetroativoBatch(patientIds: string[]): Promise<({ ok: true } & NpsRetroSendResult) | Fail> {
  const gate = await requireStaff(["gestor"]);
  if (!gate.ok) return { ok: false, error: gate.error };
  const ids = Array.from(new Set(patientIds)).slice(0, 20);
  if (ids.length === 0) return { ok: false, error: "Marque ao menos uma família." };
  try {
    const result = await sendNpsRetroativo(ids);
    revalidatePath("/gestor/nps");
    return { ok: true, ...result };
  } catch (e) {
    console.error("[NPS Retroativo Send Error]:", e);
    return { ok: false, error: "O envio foi interrompido. Abra a lista de novo para ver o que falta." };
  }
}
