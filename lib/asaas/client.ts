// Só servidor. Cliente mínimo da API v3 do Asaas.
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { cifrar, decifrar } from "@/lib/nfse/config";

export type AsaasConfig = {
  apiKey: string;
  ambiente: "SANDBOX" | "PRODUCAO";
  webhookToken: string;
  multaPct: number;
  jurosMesPct: number;
};

const BASE = { SANDBOX: "https://api-sandbox.asaas.com/v3", PRODUCAO: "https://api.asaas.com/v3" } as const;

// shortcut: reaproveita a cifra da NFS-e (campo pfx guarda a chave); trocar a service_role exige reenviar a chave.
export const cifrarChave = (apiKey: string) => cifrar({ pfx: apiKey, senha: "" }, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function carregarConfig(): Promise<AsaasConfig | null> {
  const admin = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data } = await admin.from("asaas_config").select("*").eq("clinic_id", DEV_CLINIC_ID).maybeSingle();
  if (!data) return null;
  try {
    return {
      apiKey: decifrar(data.api_key_cifrada, process.env.SUPABASE_SERVICE_ROLE_KEY!).pfx,
      ambiente: data.ambiente,
      webhookToken: data.webhook_token,
      multaPct: Number(data.multa_pct),
      jurosMesPct: Number(data.juros_mes_pct),
    };
  } catch {
    return null;
  }
}

export class AsaasError extends Error {}

async function chamar<T>(cfg: Pick<AsaasConfig, "apiKey" | "ambiente">, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE[cfg.ambiente]}${caminho}`, {
      method: metodo,
      headers: { "content-type": "application/json", access_token: cfg.apiKey, "user-agent": "clinica-facaamigos" },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AsaasError("O Asaas não respondeu. Tente de novo em instantes.");
  }
  const json = (await res.json().catch(() => ({}))) as { errors?: { description?: string }[] };
  if (res.status === 401) throw new AsaasError("Chave do Asaas inválida ou do ambiente errado. Confira em Cobrança.");
  if (!res.ok) throw new AsaasError(json.errors?.[0]?.description ?? "O Asaas recusou o pedido.");
  return json as T;
}

export type Cobranca = { id: string; status: string; bankSlipUrl?: string; invoiceUrl?: string; billingType?: string; dueDate?: string };

export const asaas = {
  conta: (c: AsaasConfig | Pick<AsaasConfig, "apiKey" | "ambiente">) => chamar<{ name?: string; email?: string }>(c, "GET", "/myAccount"),
  criarCliente: (c: AsaasConfig, d: { name: string; cpfCnpj: string; email?: string | null; mobilePhone?: string | null; externalReference: string }) =>
    chamar<{ id: string }>(c, "POST", "/customers", { ...d, notificationDisabled: false }),
  criarCobranca: (c: AsaasConfig, corpo: unknown) => chamar<Cobranca>(c, "POST", "/payments", corpo),
  consultarCobranca: (c: AsaasConfig, id: string) => chamar<Cobranca>(c, "GET", `/payments/${id}`),
  atualizarCobranca: (c: AsaasConfig, id: string, corpo: { dueDate: string }) => chamar<Cobranca>(c, "PUT", `/payments/${id}`, corpo),
  saldo: (c: AsaasConfig) => chamar<{ balance: number }>(c, "GET", "/finance/balance"),
  estornar: (c: AsaasConfig, id: string) => chamar<Cobranca>(c, "POST", `/payments/${id}/refund`, {}),
  cancelarCobranca: (c: AsaasConfig, id: string) => chamar<unknown>(c, "DELETE", `/payments/${id}`),
  pixQrCode: (c: AsaasConfig, id: string) => chamar<{ payload?: string }>(c, "GET", `/payments/${id}/pixQrCode`),
  criarAssinatura: (c: AsaasConfig, corpo: unknown) => chamar<{ id: string; status: string }>(c, "POST", "/subscriptions", corpo),
  pagamentosDaAssinatura: (c: AsaasConfig, id: string) => chamar<{ data: Cobranca[] }>(c, "GET", `/subscriptions/${id}/payments?limit=12`),
  cancelarAssinatura: (c: AsaasConfig, id: string) => chamar<unknown>(c, "DELETE", `/subscriptions/${id}`),
  registrarWebhook: (c: AsaasConfig, d: { url: string; email: string }) =>
    chamar<unknown>(c, "POST", "/webhooks", {
      name: "Sistema da clínica",
      url: d.url,
      email: d.email,
      enabled: true,
      interrupted: false,
      apiVersion: 3,
      authToken: c.webhookToken,
      sendType: "NON_SEQUENTIALLY",
      events: ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_OVERDUE", "PAYMENT_DELETED", "PAYMENT_REFUNDED", "PAYMENT_RESTORED"],
    }),
};
