import type { FamilyData } from "./family-registration-pure.ts";

type RpcClient = { rpc: unknown };

/** Única porta de escrita da família em patients/guardians (função family_update_registration). */
export async function saveFamilyRegistration(client: RpcClient, patientId: string, data: FamilyData): Promise<"ok" | "consent" | "error"> {
  // A função ainda não está em lib/database.types.ts.
  const db = client as unknown as {
    rpc: (fn: string, args: object) => PromiseLike<{ error: { message: string } | null }>;
  };
  const { error } = await db.rpc("family_update_registration", { p_patient_id: patientId, p_data: data });
  if (error) console.error("[atualizacao-cadastral] falha ao salvar:", error.message);
  if (!error) return "ok";
  return error.message.includes("consentimento_saude") ? "consent" : "error";
}
