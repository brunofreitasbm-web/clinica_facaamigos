// Tradução entre os formatos da clínica e a Cloud API da Meta — PURO (sem SDK nem
// alias "@/"), testado em tests/whatsapp-meta-pure.test.ts.
//
// Os chamadores continuam identificando o template pelo id HX... da Twilio. O
// catálogo (meta-content-catalog.json, exportado da conta Twilio por
// scripts/meta-whatsapp.ts) diz o que cada id é: nome aprovado, texto e botões.
import { createHmac, timingSafeEqual } from "node:crypto";

export const META_DEFAULT_API_VERSION = "v27.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";

/** Fora da janela de 24h: só template reabre (equivalente ao 63016 da Twilio). */
export const META_WINDOW_CLOSED_ERROR_CODES = [131047];

type Action = { id?: string | null; title?: string; type?: string; url?: string; copy_code_text?: string };
type ListItem = { id: string; item: string; description?: string | null };
type ContentBody = {
  body: string;
  button?: string;
  actions?: Action[];
  items?: ListItem[];
  add_security_recommendation?: boolean;
  code_expiration_minutes?: number;
};
export type CatalogEntry = {
  name: string;
  /** `null` = mensagem de sessão (menu/lista): não é template e só sai dentro da janela de 24h. */
  category: string | null;
  language: string;
  variables: Record<string, string>;
  types: Record<string, ContentBody>;
};
export type ContentCatalog = Record<string, CatalogEntry>;

type Json = Record<string, unknown>;
export type BuildResult = { payload: Json } | { error: string };

const digitsOf = (value: string) => value.replace(/\D/g, "");

/** Números das variáveis `{{n}}` do texto, sem repetir, em ordem crescente. */
export function placeholdersOf(text: string): string[] {
  const found = new Set([...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]));
  return [...found].sort((a, b) => Number(a) - Number(b));
}

const fill = (text: string, vars: Record<string, string>) => text.replace(/\{\{(\d+)\}\}/g, (_m, n: string) => vars[n] ?? "");

/** A Meta recusa quebra de linha, tab e 4+ espaços seguidos dentro de um parâmetro de template. */
const templateParam = (value: string) => ({ type: "text", text: value.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ") });

function contentOf(entry: CatalogEntry): { type: string; content: ContentBody } {
  const [type, content] = Object.entries(entry.types)[0];
  return { type, content };
}

function buildTemplate(entry: CatalogEntry, vars: Record<string, string>): BuildResult {
  const { type, content } = contentOf(entry);
  const components: Json[] = [];

  const names = placeholdersOf(content.body);
  const missing = names.filter((n) => !vars[n]?.trim());
  if (missing.length > 0) return { error: `Modelo "${entry.name}": faltou preencher a variável ${missing.join(", ")}.` };
  if (names.length > 0) components.push({ type: "body", parameters: names.map((n) => templateParam(vars[n])) });

  if (type === "whatsapp/authentication") {
    // O código vai duas vezes: no texto e no botão "Copiar código" (que a Meta trata como url).
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [templateParam(vars["1"])] });
  }
  (content.actions ?? []).forEach((action, index) => {
    if (type === "twilio/quick-reply") {
      // Sem o payload explícito a Meta devolve o título do botão, e os bots casam pelo id.
      components.push({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload: action.id }] });
    } else if (type === "twilio/call-to-action" && action.url) {
      const [n] = placeholdersOf(action.url);
      if (n) components.push({ type: "button", sub_type: "url", index: String(index), parameters: [{ type: "text", text: vars[n] ?? "" }] });
    }
  });

  return {
    payload: {
      type: "template",
      template: { name: entry.name, language: { code: entry.language }, ...(components.length > 0 ? { components } : {}) },
    },
  };
}

function buildInteractive(entry: CatalogEntry, vars: Record<string, string>): BuildResult {
  const { type, content } = contentOf(entry);
  const body = { text: fill(content.body, vars) };
  if (type === "twilio/list-picker") {
    const rows = (content.items ?? []).map((item) => ({
      id: item.id,
      title: fill(item.item, vars),
      ...(item.description ? { description: fill(item.description, vars) } : {}),
    }));
    return { payload: { type: "interactive", interactive: { type: "list", body, action: { button: content.button, sections: [{ rows }] } } } };
  }
  if (type === "twilio/quick-reply") {
    const buttons = (content.actions ?? []).map((a) => ({ type: "reply", reply: { id: a.id, title: a.title } }));
    return { payload: { type: "interactive", interactive: { type: "button", body, action: { buttons } } } };
  }
  return { error: `Conteúdo "${entry.name}" (${type}) não tem equivalente na Cloud API.` };
}

function buildMedia(url: string, caption: string): Json {
  const path = url.split(/[?#]/)[0].toLowerCase();
  const withCaption = caption ? { caption } : {};
  if (/\.(jpe?g|png)$/.test(path)) return { type: "image", image: { link: url, ...withCaption } };
  if (/\.(mp4|3gp)$/.test(path)) return { type: "video", video: { link: url, ...withCaption } };
  if (/\.(mp3|ogg|m4a|aac|amr)$/.test(path)) return { type: "audio", audio: { link: url } };
  const filename = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || "arquivo");
  return { type: "document", document: { link: url, filename, ...withCaption } };
}

/** Corpo do POST `/{phone_number_id}/messages`. */
export function buildMetaMessage(
  options: { to: string; message: string; mediaUrl?: string[]; contentSid?: string; contentVariables?: Record<string, string> },
  catalog: ContentCatalog,
): BuildResult {
  const to = digitsOf(options.to);
  if (!to) return { error: "Número de destino inválido." };
  const envelope = { messaging_product: "whatsapp", recipient_type: "individual", to };

  if (options.contentSid) {
    const entry = catalog[options.contentSid];
    if (!entry) return { error: `Modelo ${options.contentSid} não está no catálogo da Meta (lib/whatsapp/meta-content-catalog.json).` };
    const vars = options.contentVariables ?? {};
    const built = entry.category ? buildTemplate(entry, vars) : buildInteractive(entry, vars);
    return "error" in built ? built : { payload: { ...envelope, ...built.payload } };
  }
  const media = options.mediaUrl?.[0];
  if (media) return { payload: { ...envelope, ...buildMedia(media, options.message) } };
  return { payload: { ...envelope, type: "text", text: { body: options.message, preview_url: true } } };
}

/** Corpo do POST `/{waba_id}/message_templates` (criação). `null` = mensagem de sessão, não se cadastra. */
export function buildTemplateCreation(entry: CatalogEntry): Json | null {
  if (!entry.category) return null;
  const { type, content } = contentOf(entry);
  const base = { name: entry.name, language: entry.language, category: entry.category };
  if (type === "whatsapp/authentication") {
    return {
      ...base,
      components: [
        { type: "BODY", add_security_recommendation: content.add_security_recommendation ?? true },
        ...(content.code_expiration_minutes ? [{ type: "FOOTER", code_expiration_minutes: content.code_expiration_minutes }] : []),
        { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: content.actions?.[0]?.copy_code_text }] },
      ],
    };
  }
  const names = placeholdersOf(content.body);
  const buttons = (content.actions ?? []).map((a) => {
    if (type === "twilio/quick-reply") return { type: "QUICK_REPLY", text: a.title };
    const [n] = placeholdersOf(a.url ?? "");
    return { type: "URL", text: a.title, url: a.url?.replace(/\{\{\d+\}\}/, "{{1}}"), ...(n ? { example: [fill(a.url ?? "", entry.variables)] } : {}) };
  });
  return {
    ...base,
    components: [
      { type: "BODY", text: content.body, ...(names.length > 0 ? { example: { body_text: [names.map((n) => entry.variables[n] || "exemplo")] } } : {}) },
      ...(buttons.length > 0 ? [{ type: "BUTTONS", buttons }] : []),
    ],
  };
}

// ------------------------------------------------------------------ entrada

/** Assinatura `X-Hub-Signature-256`: HMAC-SHA256 do corpo CRU com o App Secret. */
export function isValidMetaSignature(rawBody: string, header: string | null, appSecret: string | undefined): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const received = Buffer.from(header.slice(7), "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Referência gravada em `messages.media_url`. É uma URL https (as telas filtram por
 * isso), mas só responde com o token: `lib/whatsapp/meta.ts` a troca pelo arquivo.
 */
export const metaMediaRef = (mediaId: string) => `${GRAPH_ORIGIN}/${META_DEFAULT_API_VERSION}/${encodeURIComponent(mediaId)}`;
export const isMetaMediaRef = (url: string) => url.startsWith(`${GRAPH_ORIGIN}/`);

/** Mesmo formato que a fila `twilio_inbound_queue` já guarda (InboundTwilioPayload). */
export type MetaInbound = {
  from: string;
  to: string;
  body: string;
  messageSid: string;
  mediaUrl0: string;
  mediaContentType0: string;
  media: { url: string; contentType?: string }[];
  buttonPayload?: string;
  listId?: string;
};
export type MetaEcho = { messageId: string; phone: string; body: string; mediaUrl: string | null; sentAt: string };
export type MetaStatus = { messageId: string; status: string; errorCode: string };
export type MetaEvents = {
  inbound: MetaInbound[];
  echoes: MetaEcho[];
  statuses: MetaStatus[];
  /** Contato com nome de usuário e telefone oculto: chega sem número, e a clínica identifica por telefone. */
  withoutPhone: string[];
};

type RawMedia = { id?: string; mime_type?: string; caption?: string };
type RawMessage = {
  id: string;
  from?: string;
  to?: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
} & Partial<Record<"image" | "video" | "audio" | "document" | "sticker", RawMedia>>;
type RawValue = {
  metadata?: { display_phone_number?: string; phone_number_id?: string };
  messages?: RawMessage[];
  message_echoes?: RawMessage[];
  statuses?: { id: string; status: string; errors?: { code?: number }[] }[];
};

const MEDIA_TYPES = ["image", "video", "audio", "document", "sticker"] as const;
/** Avisos do WhatsApp, não mensagens: viram ruído (ou resposta do bot) se entrarem no chat. */
const IGNORED_TYPES = new Set(["reaction", "system", "edit", "revoke", "unsupported"]);

function readContent(msg: RawMessage) {
  const kind = MEDIA_TYPES.find((t) => t === msg.type);
  const item = kind ? msg[kind] : undefined;
  const reply = msg.interactive?.button_reply;
  const list = msg.interactive?.list_reply;
  const placeholder = msg.type === "location" ? "[Localização]" : msg.type === "contacts" ? "[Contato]" : "";
  return {
    body: msg.text?.body ?? msg.button?.text ?? reply?.title ?? list?.title ?? item?.caption ?? placeholder,
    media: item?.id ? [{ url: metaMediaRef(item.id), contentType: item.mime_type }] : [],
    buttonPayload: msg.button?.payload ?? reply?.id,
    listId: list?.id,
  };
}

/**
 * Separa os eventos de um POST da Meta. Um POST pode trazer várias mensagens. Eventos
 * de outro número são ignorados: o mesmo app pode atender a clínica e o Playground.
 */
export function parseMetaWebhook(payload: unknown, phoneNumberId: string): MetaEvents {
  const events: MetaEvents = { inbound: [], echoes: [], statuses: [], withoutPhone: [] };
  const entries = (payload as { entry?: { changes?: { value?: RawValue }[] }[] } | null)?.entry ?? [];
  for (const value of entries.flatMap((e) => e.changes ?? []).map((c) => c.value)) {
    if (!value || value.metadata?.phone_number_id !== phoneNumberId) continue;
    const ours = `whatsapp:+${digitsOf(value.metadata.display_phone_number ?? "")}`;

    for (const msg of value.messages ?? []) {
      if (IGNORED_TYPES.has(msg.type)) continue;
      if (!msg.from) {
        events.withoutPhone.push(msg.id);
        continue;
      }
      const { body, media, buttonPayload, listId } = readContent(msg);
      events.inbound.push({
        from: `whatsapp:+${digitsOf(msg.from)}`,
        to: ours,
        body,
        messageSid: msg.id,
        mediaUrl0: media[0]?.url ?? "",
        mediaContentType0: media[0]?.contentType ?? "",
        media,
        buttonPayload,
        listId,
      });
    }

    // Eco da coexistência: mensagem que a equipe digitou no celular. `to` é a família.
    for (const msg of value.message_echoes ?? []) {
      if (IGNORED_TYPES.has(msg.type) || !msg.to) continue;
      const { body, media } = readContent(msg);
      events.echoes.push({
        messageId: msg.id,
        phone: `+${digitsOf(msg.to)}`,
        body,
        mediaUrl: media[0]?.url ?? null,
        sentAt: new Date(Number(msg.timestamp) * 1000 || Date.now()).toISOString(),
      });
    }

    for (const st of value.statuses ?? []) {
      events.statuses.push({ messageId: st.id, status: st.status, errorCode: st.errors?.[0]?.code ? String(st.errors[0].code) : "" });
    }
  }
  return events;
}
