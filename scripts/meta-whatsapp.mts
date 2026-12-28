// Prepara e confere o WhatsApp direto na Meta (docs/migracao-whatsapp-cloud-api.md).
//   npm run meta:whatsapp                       confere token, número e modelos (só leitura)
//   npm run meta:whatsapp -- create             mostra os modelos que faltam na WABA
//   npm run meta:whatsapp -- create --confirm   envia os que faltam para aprovação da Meta
// Lê META_WABA_ID, META_PHONE_NUMBER_ID e META_ACCESS_TOKEN do ambiente ou do .env.local.
import { existsSync, readFileSync } from "node:fs";
import { META_DEFAULT_API_VERSION, buildTemplateCreation, type ContentCatalog } from "../lib/whatsapp/meta-pure.ts";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { META_WABA_ID: waba, META_PHONE_NUMBER_ID: phoneId, META_ACCESS_TOKEN: token } = process.env;
if (!waba || !phoneId || !token) {
  console.error("Faltam META_WABA_ID, META_PHONE_NUMBER_ID ou META_ACCESS_TOKEN.");
  process.exit(1);
}
const base = `https://graph.facebook.com/${process.env.META_API_VERSION || META_DEFAULT_API_VERSION}`;

async function graph(path: string, body?: unknown) {
  const res = await fetch(path.startsWith("https://") ? path : `${base}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.error_user_msg || json.error?.message || `HTTP ${res.status}`);
  return json;
}

const phone = await graph(`${phoneId}?fields=display_phone_number,verified_name,quality_rating,code_verification_status`);
console.log("Número:", phone.display_phone_number, "|", phone.verified_name, "| qualidade", phone.quality_rating, "|", phone.code_verification_status);
const apps = await graph(`${waba}/subscribed_apps`);
console.log("Webhook inscrito na WABA:", apps.data.length > 0 ? "sim" : "NÃO");

type Remote = { name: string; status: string; language: string };
const remote: Remote[] = [];
let next: string | undefined = `${waba}/message_templates?fields=name,status,language&limit=100`;
while (next) {
  const page: { data: Remote[]; paging?: { next?: string } } = await graph(next);
  remote.push(...page.data);
  next = page.paging?.next;
}

const catalog: ContentCatalog = JSON.parse(readFileSync(new URL("../lib/whatsapp/meta-content-catalog.json", import.meta.url), "utf8"));
const templates = Object.values(catalog).filter((e) => e.category);
const missing = templates.filter((e) => !remote.some((r) => r.name === e.name && r.language === e.language));
for (const e of templates) {
  console.log((remote.find((r) => r.name === e.name && r.language === e.language)?.status ?? "FALTA").padEnd(10), e.name);
}

if (process.argv[2] === "create") {
  const confirm = process.argv.includes("--confirm");
  for (const entry of missing) {
    const body = buildTemplateCreation(entry);
    if (!confirm) {
      console.log(JSON.stringify(body, null, 2));
      continue;
    }
    try {
      const created = await graph(`${waba}/message_templates`, body);
      console.log("Enviado:", entry.name, created.status);
    } catch (err) {
      console.error("Recusado:", entry.name, err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  }
  if (!confirm) console.log(`${missing.length} modelo(s) faltando. Use --confirm para enviar.`);
}
