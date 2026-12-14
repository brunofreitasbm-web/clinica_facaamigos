import { NextResponse, type NextRequest } from "next/server";
import { safeSecretEqual } from "@/lib/cron-auth";
import { carregarConfig } from "@/lib/asaas/client";
import { statusDoEvento } from "@/lib/asaas/pure";
import { aplicarStatus } from "@/lib/asaas/sync";

/** Webhook do Asaas: autentica pelo token que o próprio sistema registrou (header asaas-access-token). */
export async function POST(req: NextRequest) {
  const cfg = await carregarConfig();
  if (!cfg || !safeSecretEqual(req.headers.get("asaas-access-token"), cfg.webhookToken)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { event?: string; payment?: { id?: string; status?: string; billingType?: string; paymentDate?: string } };
    const novo = statusDoEvento(body.event ?? "");
    if (novo && body.payment?.id) {
      await aplicarStatus(body.payment.id, novo, {
        billingType: body.payment.billingType,
        asaasStatus: body.payment.status,
        paymentDate: body.payment.paymentDate,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Asaas Webhook Error]:", error);
    // 500 faz o Asaas reenviar: o aplicarStatus é idempotente.
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
