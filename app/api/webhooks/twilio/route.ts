import { NextRequest, NextResponse } from "next/server";
import { isValidTwilioSignature } from "@/lib/twilio";
import { readTwilioForm } from "@/lib/twilio-form";
import { enqueueInbound, markInbound } from "@/lib/twilio-inbound-queue";
import { processInboundTwilioMessage, type InboundTwilioPayload } from "@/lib/twilio-inbound";
import { resolveWhatsAppProviderId } from "@/lib/whatsapp/provider-pure";

// Segmento de rota (Next 16): teto de execução da função na Vercel. O trabalho
// agendado com `after()` (extração de documentos por IA, enriquecimento do lead
// — lib/whatsapp-cold-media.ts, lib/twilio-anamnesis-bot.ts) roda DEPOIS da
// resposta ao Twilio, mas ainda dentro deste limite.
export const maxDuration = 60;

const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?>\n<Response></Response>`;

export async function GET() {
  return NextResponse.json({
    status: "Twilio Webhook Ativo",
    service: "Chatbot de Planos de Saúde & Atendimento Automatizado",
    timestamp: new Date().toISOString(),
  });
}

export async function POST(req: NextRequest) {
  try {
    let from = "";
    let bodyText = "";
    let to = "";
    let messageSid = "";

    let mediaUrl0 = "";
    let mediaContentType0 = "";
    // NumMedia + MediaUrl{i}/MediaContentType{i}: Twilio manda o total de
    // anexos da mensagem (o WhatsApp normalmente entrega 1 por mensagem, mas
    // o formato suporta mais). Usado pela ingestão de documentos
    // (lib/whatsapp-cold-media.ts) e pelo bot de anamnese, que guarda todos os
    // anexos da etapa — mediaUrl0/mediaContentType0 continuam existindo à
    // parte por compatibilidade.
    let media: { url: string; contentType?: string }[] = [];

    function collectMedia(get: (key: string) => string | null): { url: string; contentType?: string }[] {
      const numMedia = Number(get("NumMedia") ?? "0") || 0;
      const items: { url: string; contentType?: string }[] = [];
      for (let i = 0; i < numMedia; i++) {
        const url = get(`MediaUrl${i}`);
        if (url) items.push({ url, contentType: get(`MediaContentType${i}`) ?? undefined });
      }
      return items;
    }

    const contentType = req.headers.get("content-type") || "";
    // Parâmetros crus pra validação de assinatura — twilio.validateRequest
    // exige o dicionário exato que o Twilio assinou. Só o POST
    // form-urlencoded é o formato real que o Twilio envia; os outros ramos
    // existem para depuração manual (curl/Postman) e nunca chegam assinados.
    let signatureParams: Record<string, string> = {};

    if (contentType.includes("application/x-www-form-urlencoded")) {
      const { form: formData, params } = await readTwilioForm(req);
      from = formData.get("From")?.toString() || "";
      bodyText = formData.get("Body")?.toString() || "";
      to = formData.get("To")?.toString() || "";
      messageSid = formData.get("MessageSid")?.toString() || formData.get("SmsSid")?.toString() || "";
      mediaUrl0 = formData.get("MediaUrl0")?.toString() || "";
      mediaContentType0 = formData.get("MediaContentType0")?.toString() || "";
      media = collectMedia((key) => formData.get(key)?.toString() ?? null);
      signatureParams = params;
    } else if (contentType.includes("application/json")) {
      const json = await req.json();
      from = json.From || json.from || "";
      bodyText = json.Body || json.body || json.message || "";
      to = json.To || json.to || "";
      messageSid = json.MessageSid || json.SmsSid || "";
      mediaUrl0 = json.MediaUrl0 || json.mediaUrl0 || "";
      mediaContentType0 = json.MediaContentType0 || json.mediaContentType0 || "";
      media = collectMedia((key) => (json[key] ?? null) as string | null);
    } else {
      try {
        const { form: formData, params } = await readTwilioForm(req);
        from = formData.get("From")?.toString() || "";
        bodyText = formData.get("Body")?.toString() || "";
        to = formData.get("To")?.toString() || "";
        messageSid = formData.get("MessageSid")?.toString() || formData.get("SmsSid")?.toString() || "";
        mediaUrl0 = formData.get("MediaUrl0")?.toString() || "";
        mediaContentType0 = formData.get("MediaContentType0")?.toString() || "";
        media = collectMedia((key) => formData.get(key)?.toString() ?? null);
        signatureParams = params;
      } catch {
        const text = await req.text();
        const params = new URLSearchParams(text);
        from = params.get("From") || "";
        bodyText = params.get("Body") || "";
        to = params.get("To") || "";
        messageSid = params.get("MessageSid") || params.get("SmsSid") || "";
        mediaUrl0 = params.get("MediaUrl0") || "";
        mediaContentType0 = params.get("MediaContentType0") || "";
        media = collectMedia((key) => params.get(key));
        signatureParams = Object.fromEntries(params.entries());
      }
    }

    if (!isValidTwilioSignature(req, signatureParams)) {
      console.error("[Twilio Webhook Signature Error]: assinatura inválida ou ausente — requisição rejeitada.");
      return NextResponse.json({ success: false, error: "Assinatura inválida." }, { status: 403 });
    }

    // Sem PII no log: telefone mascarado, corpo só pelo tamanho.
    console.log(`[Twilio Webhook Received] From: ***${String(from).slice(-4)} | BodyLen: ${bodyText?.length ?? 0} | Media: ${mediaUrl0 ? "sim" : "não"}`);

    const payload: InboundTwilioPayload = {
      from,
      to,
      body: bodyText,
      messageSid,
      mediaUrl0,
      mediaContentType0,
      media,
      // Respostas interativas (botão do template / item de lista) — só vêm no
      // corpo form-encoded; JSON/texto simples não têm esses campos.
      buttonPayload: signatureParams.ButtonPayload || undefined,
      listId: signatureParams.ListId || undefined,
    };

    // Número compartilhado: com a Meta ativa, a mesma mensagem costuma chegar por ela. Aqui só
    // entra na fila; /api/twilio/inbound-retry responde se não houver a cópia da Meta.
    if (from.startsWith("whatsapp:") && resolveWhatsAppProviderId(process.env.WHATSAPP_PROVIDER) === "meta") {
      // Sem fila, o erro faz a Twilio chamar a função de fallback, que grava na mesma fila.
      if (!(await enqueueInbound(payload, "app"))) throw new Error("fila indisponível com a Meta ativa");
      return new NextResponse(EMPTY_TWIML, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }

    // Fila durável: grava o payload ANTES de processar. Se o processamento
    // quebrar (Gemini fora, banco instável, deploy no meio), a linha fica
    // 'pending' e o cron /api/twilio/inbound-retry reprocessa — a Twilio não
    // reentrega por conta própria quando respondemos 200. Se nem o enqueue
    // funcionar, processa direto (comportamento antigo) em vez de perder.
    const queued = await enqueueInbound(payload, "app");
    try {
      await processInboundTwilioMessage(payload);
      if (queued) await markInbound(queued, "done");
    } catch (processErr) {
      console.error("[Twilio Webhook Process Error]:", processErr);
      if (queued) {
        await markInbound(queued, "pending", processErr);
      } else {
        throw processErr; // sem fila e sem processar: devolve erro como antes
      }
    }


    // Sempre devolve TwiML vazio: a resposta já foi enviada acima via REST
    // (client.messages.create), que é o único jeito de capturar o `sid` e
    // logar o outbound em `messages`/`twilio_conversations`. Devolver
    // também um <Message> aqui fazia o Twilio entregar a mesma resposta
    // DUAS VEZES para a família — bug corrigido nesta entrega.
    return new NextResponse(EMPTY_TWIML, {
      status: 200,
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
      },
    });
  } catch (error) {
    console.error("[Twilio Webhook Error]:", error);
    return NextResponse.json({ success: false, error: "Erro interno no webhook Twilio" }, { status: 400 });
  }
}
