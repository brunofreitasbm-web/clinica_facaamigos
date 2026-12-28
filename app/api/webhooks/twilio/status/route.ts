import { NextRequest, NextResponse } from "next/server";
import { readTwilioForm } from "@/lib/twilio-form";
import { applyDeliveryStatus } from "@/lib/whatsapp/delivery-status";
import { isValidTwilioSignature } from "@/lib/twilio";

/**
 * Webhook de Callback de Status da Twilio.
 * Atualiza o `delivery_status` da tabela `messages` em tempo real
 * quando a Twilio/Meta confirma o envio, entrega ou falha (ex: Erro 63016).
 */

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let messageSid = "";
    let messageStatus = "";
    let errorCode = "";
    let signatureParams: Record<string, string> = {};

    if (contentType.includes("application/x-www-form-urlencoded")) {
      const { form: formData, params } = await readTwilioForm(req);
      messageSid = formData.get("MessageSid")?.toString() || formData.get("SmsSid")?.toString() || "";
      messageStatus = formData.get("MessageStatus")?.toString() || "";
      errorCode = formData.get("ErrorCode")?.toString() || "";
      signatureParams = params;
    } else {
      // A Twilio sempre manda callbacks de status como x-www-form-urlencoded;
      // este ramo cobre só reenvios manuais/teste como texto puro.
      const text = await req.text();
      const params = new URLSearchParams(text);
      messageSid = params.get("MessageSid") || params.get("SmsSid") || "";
      messageStatus = params.get("MessageStatus") || "";
      errorCode = params.get("ErrorCode") || "";
      signatureParams = Object.fromEntries(params.entries());
    }

    if (!isValidTwilioSignature(req, signatureParams)) {
      console.error("[Twilio Status Webhook Signature Error]: assinatura inválida ou ausente — requisição rejeitada.");
      return NextResponse.json({ success: false, error: "Assinatura inválida." }, { status: 403 });
    }

    if (!messageSid) {
      return NextResponse.json({ success: false, error: "MessageSid ausente." }, { status: 400 });
    }

    console.log(`[Twilio Status Webhook] SID: ${messageSid} | Status: ${messageStatus} | ErrorCode: ${errorCode}`);

    if ((await applyDeliveryStatus(messageSid, messageStatus, errorCode)) === "status_regression") {
      return NextResponse.json({ success: true, skipped: "status_regression" });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[Twilio Status Webhook Error]:", err);
    return NextResponse.json({ success: false, error: "Erro interno" }, { status: 500 });
  }
}
