// Abre a foto de perfil/mural do paciente (bucket privado `patient-photos`)
// via GET + 302 para URL assinada, permitindo <img loading="lazy"> sem gerar
// dezenas de URLs assinadas durante o SSR.
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { notFoundPage, requireSession, respondWithSignedFile } from "@/lib/file-access-server";
import { isUuid } from "@/lib/uuid";

const PATIENT_PHOTOS_BUCKET = "patient-photos";

export async function GET(_request: NextRequest, ctx: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await ctx.params;
  if (!isUuid(patientId)) return notFoundPage();

  const session = await requireSession();
  if (session instanceof NextResponse) return session;

  // SELECT com o client de sessão: a RLS de `patients` decide o acesso.
  const { data: patient } = await session.supabase
    .from("patients")
    .select("id, clinic_id, photo_storage_path")
    .eq("id", patientId)
    .maybeSingle();

  if (!patient?.photo_storage_path) return notFoundPage();

  return respondWithSignedFile({
    userId: session.userId,
    tableName: "patients",
    rowId: patient.id,
    clinicId: patient.clinic_id ?? null,
    storagePath: patient.photo_storage_path,
    bucket: PATIENT_PHOTOS_BUCKET,
  });
}
