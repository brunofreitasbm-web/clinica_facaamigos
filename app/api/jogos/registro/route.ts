import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { readJogosRequest } from "@/lib/jogos/route";
import { parseRegistroBody } from "@/lib/jogos/pure";

// Registro idempotente de partida (atividade complementar, não é avaliação).
// Só acrescenta: não há rota de alteração nem de exclusão. HMAC, sem sessão.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const signed = await readJogosRequest(req, "jogos-registro", 300);
  if (!signed.ok) return signed.response;

  const parsed = parseRegistroBody(signed.body);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: `Campo inválido: ${parsed.motivo}.` }, { status: 400 });
  }
  const r = parsed.value;

  const admin = createAdminClient();
  const { data: patient, error: pErr } = await admin
    .from("patients")
    .select("id, clinic_id")
    .eq("id", r.participanteId)
    .maybeSingle();
  if (pErr) {
    console.error("[jogos/registro] falha ao consultar participante");
    return NextResponse.json({ ok: false, error: "Erro interno." }, { status: 500 });
  }
  if (!patient || patient.clinic_id !== DEV_CLINIC_ID) {
    return NextResponse.json({ ok: false, error: "Participante não encontrado." }, { status: 404 });
  }

  const { error } = await admin.from("game_activity_records").insert({
    clinic_id: patient.clinic_id,
    patient_id: patient.id,
    therapist_id: null,
    therapist_name_snapshot: r.aplicadoPorNome ?? "Plataforma de jogos",
    game_key: r.jogo,
    game_name_snapshot: r.jogoNome,
    level: r.nivel,
    played_at: r.jogadoEm,
    score: r.pontos,
    duration_s: r.duracaoS,
    plays: r.jogadas,
    idempotency_key: r.idempotencia,
  });
  if (error) {
    // 23505 = violação de unicidade: a chave de idempotência já foi gravada.
    if (error.code === "23505") return NextResponse.json({ ok: true, duplicado: true });
    console.error("[jogos/registro] falha ao gravar:", error.code);
    return NextResponse.json({ ok: false, error: "Erro interno." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, duplicado: false });
}
