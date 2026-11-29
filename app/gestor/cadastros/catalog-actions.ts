import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { ActionResult } from "@/lib/action-result";
import { slugifyLabel } from "@/lib/text-normalize";

const UNIQUE_VIOLATION = "23505";

type CatalogResult = PromiseLike<{ error: { code?: string } | null }>;

// As tabelas de catálogo têm colunas diferentes; o tipo gerado do client não aceita o nome da tabela como parâmetro.
interface CatalogClient {
  from(table: string): {
    insert(row: Record<string, unknown>): CatalogResult;
    update(patch: Record<string, unknown>): { eq(column: "id", value: string): CatalogResult };
  };
}

async function catalogClient(): Promise<CatalogClient> {
  return (await createClient()) as unknown as CatalogClient;
}

interface CatalogTarget {
  table: string;
  path: string;
}

interface InsertMessages {
  duplicate: string;
  denied: string;
}

export async function insertCatalogRow(
  { table, path }: CatalogTarget,
  row: Record<string, unknown>,
  messages: InsertMessages,
): Promise<ActionResult> {
  const supabase = await catalogClient();
  const { error } = await supabase.from(table).insert({ clinic_id: DEV_CLINIC_ID, ...row });

  if (error) {
    return { success: false, error: error.code === UNIQUE_VIOLATION ? messages.duplicate : messages.denied };
  }

  revalidatePath(path);
  return { success: true };
}

export function makeToggleActive({ table, path }: CatalogTarget, failure: string) {
  return async (id: string, active: boolean): Promise<ActionResult> => {
    const supabase = await catalogClient();
    const { error } = await supabase.from(table).update({ active }).eq("id", id);

    if (error) return { success: false, error: failure };

    revalidatePath(path);
    return { success: true };
  };
}

interface SlugCatalogConfig extends CatalogTarget {
  withDiscipline: boolean;
  messages: InsertMessages & { noName: string; renameFailed: string };
}

/**
 * Catálogos com `value` (slug estável, chave gravada em tabelas append-only) e
 * `label` editável. Só o rótulo muda depois de criado, e não há delete.
 */
export function makeSlugCatalogActions(config: SlugCatalogConfig) {
  const { messages } = config;

  async function create(formData: FormData): Promise<ActionResult> {
    const label = String(formData.get("label") ?? "").trim();
    const discipline = config.withDiscipline ? String(formData.get("discipline") ?? "").trim() : null;

    if (!label) return { success: false, error: messages.noName };

    const value = slugifyLabel(label);
    if (!value || value.length < 2) {
      return { success: false, error: "Nome inválido — use letras ou números." };
    }

    const row = config.withDiscipline ? { value, label, discipline: discipline || null } : { value, label };
    return insertCatalogRow(config, row, messages);
  }

  async function renameLabel(id: string, formData: FormData): Promise<ActionResult> {
    const label = String(formData.get("label") ?? "").trim();
    if (!label) return { success: false, error: messages.noName };

    const supabase = await catalogClient();
    const { error } = await supabase.from(config.table).update({ label }).eq("id", id);

    if (error) return { success: false, error: messages.renameFailed };

    revalidatePath(config.path);
    return { success: true };
  }

  return { create, renameLabel };
}
