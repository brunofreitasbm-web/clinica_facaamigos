// scripts/rotate-family-passwords.mjs
//
// Ação MANUAL de produção (AGENTS.md: dados em produção são ação separada e explícita).
// Antes da correção, a senha das contas da família era `OtpAuth_Resp_<telefone>_<clinic_id[0..8]>`,
// derivável por quem soubesse o telefone. O código novo troca a senha por uma aleatória a cada login,
// mas contas que não voltam a logar ficam com a senha antiga. Este script rotaciona todas de uma vez.
//
// Uso (depois do deploy da correção):
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/rotate-family-passwords.mjs          # simula
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/rotate-family-passwords.mjs --apply  # grava
//
// Não derruba sessões abertas (JWT); a família só precisa de um novo OTP no próximo login.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const apply = process.argv.includes("--apply");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.");

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: profiles, error } = await admin.from("profiles").select("id").eq("role", "responsavel");
if (error) throw error;

console.log(`${profiles.length} contas de responsável. Modo: ${apply ? "APLICAR" : "simulação"}`);
let ok = 0;
let failed = 0;
for (const { id } of profiles) {
  if (!apply) continue;
  const { error: upErr } = await admin.auth.admin.updateUserById(id, { password: randomBytes(32).toString("base64url") });
  if (upErr) {
    failed++;
    console.error(`falhou ${id}: ${upErr.message}`);
  } else ok++;
}
if (apply) console.log(`rotacionadas: ${ok}, falhas: ${failed}`);
else console.log("Nada foi gravado. Rode de novo com --apply.");
