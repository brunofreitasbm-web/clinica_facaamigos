import { NextRequest, NextResponse } from "next/server";
import { enqueueInbound, markInbound } from "@/lib/twilio-inbound-queue";
import { processInboundTwilioMessage } from "@/lib/twilio-inbound";
import { applyDeliveryStatus } from "@/lib/whatsapp/delivery-status";
import { isValidMetaSignature, parseMetaWebhook, type MetaInbound } from "@/lib/whatsapp/meta-pure";
import { recordPhoneEcho } from "@/lib/whatsapp/phone-echo";
import { resolveWhatsAppProviderId } from "@/lib/whatsapp/provider-pure";

/**
 * Webhook da Cloud API da Meta: mensagens recebidas, status de entrega e ecos do celular
 * (coexistência). O processamento da mensagem é o mesmo da Twilio (fila + bots).
 */
export const maxDuration = 60;

/** Verificação que a Meta faz ao cadastrar o endereço no painel do app. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const token = process.env.META_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

async function handleInbound(payload: MetaInbound): Promise<void> {
  const queued = await enqueueInbound(payload, "app");
  try {
    await processInboundTwilioMessage(payload);
    if (queued) await markInbound(queued, "done");
  } catch (err) {
    console.error("[Meta Webhook Process Error]:", err);
    if (!queued) throw err;
    await markInbound(queued, "pending", err);
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!isValidMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET)) {
    console.error("[Meta Webhook]: assinatura inválida ou ausente — requisição rejeitada.");
    return NextResponse.json({ success: false, error: "Assinatura inválida." }, { status: 403 });
  }

  try {
    const events = parseMetaWebhook(JSON.parse(rawBody), process.env.META_PHONE_NUMBER_ID ?? "");

    for (const st of events.statuses) await applyDeliveryStatus(st.messageId, st.status, st.errorCode);
    for (const echo of events.echoes) await recordPhoneEcho(echo);
    for (const id of events.withoutPhone) {
      console.error(`[Meta Webhook]: mensagem ${id} sem telefone (contato com nome de usuário) — responda pelo WhatsApp do celular.`);
    }

    // Número compartilhado: a Meta entrega a mesma mensagem aqui e na Twilio, com ids diferentes.
    // Enquanto a Twilio é o provedor, ela responde. O 200 evita que a Meta guarde a mensagem para
    // reenvio e o bot responda conversas antigas no momento da virada.
    if (events.inbound.length > 0 && resolveWhatsAppProviderId(process.env.WHATSAPP_PROVIDER) !== "meta") {
      console.log(`[Meta Webhook]: ${events.inbound.length} mensagem(ns) ignorada(s); o provedor ativo não é a Meta.`);
      return NextResponse.json({ success: true, skipped: "provider_inactive" });
    }
    for (const message of events.inbound) await handleInbound(message);
    return NextResponse.json({ success: true });
  } catch (err) {
    // 500 = a Meta tenta de novo; mensagem repetida é descartada pelo id.
    console.error("[Meta Webhook Error]:", err);
    return NextResponse.json({ success: false, error: "Erro interno" }, { status: 500 });
  }
}
