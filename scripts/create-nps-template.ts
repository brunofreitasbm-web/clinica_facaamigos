// Cria na Twilio (Content API) o template da pesquisa de espaço e equipe do disparo
// retroativo (lib/nps-retroativo.ts) e o envia à Meta como UTILITY.
//
//   fa_clinica_nps_retro   pergunta 1 (espaço) com 3 botões: Ótimo / Bom / Pode melhorar
//
// Os ids dos botões (nps_otimo=5, nps_bom=4, nps_melhorar=2) chegam ao webhook como
// `ButtonPayload` e são lidos por lib/nps-reply-pure.ts: não mude sem mudar lá.
// A pergunta 2 (equipe), o comentário e o convite ao portal são mensagens de sessão
// (janela de 24h aberta pela resposta), sem aprovação.
//
// Por padrão só MOSTRA o que seria criado. Para criar de verdade:
//   npx tsx scripts/create-nps-template.ts --confirm
//
// `allow_category_change: false`: se a Meta entender que é marketing, REJEITA em vez de
// reclassificar sozinha (marketing é cobrado mais caro; a decisão de mudar o texto é nossa).
import fs from "fs";
import path from "path";
import twilio from "twilio";

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      process.env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim().replace(/^"|"$/g, "");
    }
  }
}

const BRAND_LINE = "FaçaAmigos - Centro de Terapia Comportamental";

// Regras da Meta: corpo não começa nem termina com variável; nenhuma variável ao lado de outra.
const BODY =
  "Olá, {{1}}! 💙\n\n" +
  "Esta pesquisa vai direto para a direção do FaçaAmigos, sem intermediários. " +
  "Sua opinião nos ajuda a cuidar melhor de {{2}} e da sua família, e leva menos de 1 minuto.\n\n" +
  "Primeiro, sobre o espaço: como você avalia o ambiente da clínica?\n\n" +
  BRAND_LINE;

const ACTIONS = [
  { title: "Ótimo", id: "nps_otimo" },
  { title: "Bom", id: "nps_bom" },
  { title: "Pode melhorar", id: "nps_melhorar" },
];

async function main() {
  console.log("──── fa_clinica_nps_retro · UTILITY (aprovação Meta)");
  console.log(`${BODY}\n[ ${ACTIONS.map((a) => a.title).join(" ]  [ ")} ]\n`);

  if (!process.argv.includes("--confirm")) {
    console.log("Nada foi enviado à Twilio. Rode com --confirm para criar e submeter à aprovação.");
    return;
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    console.error("ERRO: TWILIO_ACCOUNT_SID ou TWILIO_AUTH_TOKEN não definidos no .env.local");
    process.exit(1);
  }
  const client = twilio(accountSid, authToken);

  const content = await client.content.v1.contents.create({
    friendly_name: "fa_clinica_nps_retro_v1",
    language: "pt_BR",
    variables: { "1": "Nome do responsável", "2": "Nome da criança" },
    types: { "twilio/quick-reply": { body: BODY, actions: ACTIONS } },
  } as never);
  console.log(`Conteúdo criado: ${content.sid}`);

  const approval = await client.content.v1.contents(content.sid).approvalCreate.create({
    name: "fa_clinica_nps_retro",
    category: "UTILITY",
    allow_category_change: false,
  } as never);
  console.log(`Enviado à Meta. Status: ${approval.status} | Categoria: ${approval.category}`);
  console.log("\nQuando estiver 'approved' (minutos a 48h), configure na Vercel:");
  console.log(`TWILIO_NPS_RETRO_TEMPLATE_CONTENT_SID=${content.sid}`);
}

main().catch((err) => {
  console.error("Erro:", err?.message ?? err);
  process.exit(1);
});
