import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { readJogosRequest } from "@/lib/jogos/route";
import { matchCandidatos, parseLookupBody } from "@/lib/jogos/pure";

// Busca de participante pela plataforma de jogos (contrato: interativa/docs/integracao-contrato.md).
// Autenticada por HMAC; nunca chamada por navegador. Sempre 200 com lista (vazia se
// não achar), para não revelar se o CPF existe. Nunca devolve nome, CPF ou telefone.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const signed = await readJogosRequest(req, "jogos-lookup", 30);
  if (!signed.ok) return signed.response;

  const parsed = parseLookupBody(signed.body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: "Corpo inválido." }, { status: 400 });
  const { cpf, nascimento } = parsed.value;

  const admin = createAdminClient();
  // A data de nascimento restringe o conjunto; o CPF (sem máscara) é comparado em memória
  // porque há cadastros antigos com máscara em patients.cpf e guardians.cpf.
  const { data: patients, error } = await admin
    .from("patients")
    .select("id, full_name, birth_date, cpf")
    .eq("clinic_id", DEV_CLINIC_ID)
    .eq("birth_date", nascimento);
  if (error) {
    console.error("[jogos/lookup] falha ao consultar participantes");
    return NextResponse.json({ ok: false, error: "Erro interno." }, { status: 500 });
  }
  if (!patients || patients.length === 0) return NextResponse.json({ candidatos: [] });

  const { data: guardians, error: gErr } = await admin
    .from("guardians")
    .select("patient_id, cpf")
    .in(
      "patient_id",
      patients.map((p) => p.id),
    );
  if (gErr) {
    console.error("[jogos/lookup] falha ao consultar responsáveis");
    return NextResponse.json({ ok: false, error: "Erro interno." }, { status: 500 });
  }

  return NextResponse.json({ candidatos: matchCandidatos(cpf, patients, guardians ?? [], new Date()) });
}
