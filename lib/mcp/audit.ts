// Registro de auditoria das edições/envios do MCP. Falha FECHADA: sem registro, quem chama não grava nem envia.
// Mesma lógica do `audit` interno de write-tools.ts (que continua como está).
import { DEV_CLINIC_ID } from "@/lib/constants";
import type { Db } from "./patient-facts";

export async function auditMcp(db: Db, action: string, table: string, rowId: string, before: unknown, after: unknown): Promise<void> {
  const { error } = await db.from("audit_log").insert({
    action,
    table_name: table,
    row_id: rowId,
    clinic_id: DEV_CLINIC_ID,
    actor_id: null,
    before: (before ?? null) as never,
    after: { via: "mcp", ...(after as object) } as never,
  });
  if (error) throw new Error(`audit_log falhou: ${error.message}`);
}
