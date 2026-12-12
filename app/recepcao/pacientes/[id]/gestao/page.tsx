import { PageHeader } from "@/components/page-header";
import { SIGNED_URL_TTL_SECONDS } from "@/lib/file-access";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { APPOINTMENT_STATUS_STYLE } from "@/lib/appointment-status-style";
import { buildWhatsappLink } from "@/lib/whatsapp-message";
import { logRecordAccess } from "@/lib/record-access-log";
import { fmtDate as fmtDateShared } from "@/lib/format";
import { DocumentsTable } from "@/components/prontuario/documents-table";
import { DOCUMENT_ROW_COLUMNS, mapDocumentRows } from "@/lib/patient-dossier";
import {
  PatientManagementPanel,
  type AppointmentRow,
  type ProfessionalRow,
} from "./patient-management-panel";
import type { ConvenioRow, InsurerOption } from "./convenios-panel";
import type { ChargeRow } from "./charges-panel";
import type { PatientTagRow } from "./patient-tags";
import { TeamPanel, type TeamMemberRow, type ProfileOption } from "./team-panel";
import { GuardiansPanel, type GuardianRow } from "./guardians-panel";
import { isParticularInsurerName } from "@/lib/patient-plan-pure";
import { PageContainer } from "@/components/page-container";

export const dynamic = "force-dynamic";

const fmtDate = (iso: string | null | undefined) => fmtDateShared(iso, CLINIC_TIMEZONE);

export default async function GestaoPacientePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: patient, error: patientError } = await supabase
    .from("patients")
    .select(
      "id, full_name, birth_date, status, complaint, cid, support_level, medication, allergies, comorbidities, entry_source, photo_storage_path, address_cep, address_logradouro, address_numero, address_complemento, address_bairro, address_cidade, address_uf, private_specialties",
    )
    .eq("id", id)
    .maybeSingle();

  if (!patient || patientError) notFound();

  // Interessado ainda não é paciente: sem prontuário até o plano ser autorizado.
  if (patient.status === "interessado") redirect("/recepcao/pacientes/pendencias");

  await logRecordAccess(supabase, id, "gestao");

  const [
    { data: guardians },
    { data: tagsRaw },
    { data: insuranceRaw },
    { data: insurersRaw },
    { data: teamRaw },
    { data: chargesRaw },
    { data: appointmentsRaw },
    { data: documents },
  ] = await Promise.all([
    supabase
      .from("guardians")
      .select("id, full_name, phone, email, relationship, is_financial, google_calendar_opt_in")
      .eq("patient_id", id),
    supabase.from("patient_tags").select("id, label").eq("patient_id", id).order("created_at"),
    supabase
      .from("patient_insurance")
      .select("id, insurer_id, is_private, plan_name, card_number, insurers(name)")
      .eq("patient_id", id),
    supabase.from("insurers").select("id, name").eq("clinic_id", DEV_CLINIC_ID).order("name"),
    supabase
      .from("patient_access")
      .select("id, profile_id, role_in_team, discipline, profiles!profile_id(full_name, discipline, council_type)")
      .eq("patient_id", id)
      .eq("access_type", "terapeuta")
      .is("revoked_at", null),
    supabase
      .from("patient_charges")
      .select("id, description, amount, status, due_date, created_at")
      .eq("patient_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("appointments")
      .select("id, starts_at, status")
      .eq("patient_id", id)
      .not("status", "in", NON_OCCURRED_IN_FILTER)
      .order("starts_at", { ascending: false })
      .limit(30),
    supabase
      .from("documents")
      .select(DOCUMENT_ROW_COLUMNS)
      .eq("patient_id", id)
      .order("uploaded_at", { ascending: false }),
  ]);

  const { data: candidatesRaw } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("role", ["terapeuta", "supervisor"])
    .eq("hidden_in_app", false)
    .eq("active", true)
    .order("full_name");

  const candidates: ProfileOption[] = candidatesRaw ?? [];

  const teamMembers: TeamMemberRow[] = (teamRaw ?? []).map((t) => {
    const profile = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
    return {
      id: t.id,
      profileName: profile?.full_name ?? "—",
      roleInTeam: t.role_in_team as TeamMemberRow["roleInTeam"],
      discipline: t.discipline,
    };
  });

  const guardianRows: GuardianRow[] = (guardians ?? []).map((g) => ({
    id: g.id,
    fullName: g.full_name,
    relationship: g.relationship,
    email: g.email,
    googleCalendarOptIn: g.google_calendar_opt_in ?? false,
  }));

  const primaryGuardian =
    pickFinancialOrFirst(guardians) ?? null;

  const tags: PatientTagRow[] = (tagsRaw ?? []).map((t) => ({ id: t.id, label: t.label }));

  const { data: specialtyOptions } = (insuranceRaw ?? []).some((pi) => pi.is_private)
    ? await supabase.from("specialties").select("value, label").eq("clinic_id", DEV_CLINIC_ID).eq("active", true).order("sort_order")
    : { data: [] };

  const convenios: ConvenioRow[] = (insuranceRaw ?? []).map((pi) => ({
    id: pi.id,
    insurerId: pi.insurer_id ?? "",
    insurerName:
      (Array.isArray(pi.insurers) ? pi.insurers[0]?.name : pi.insurers?.name) ?? "Convênio sem nome",
    planName: pi.plan_name,
    cardNumber: pi.card_number,
    particular: pi.is_private ? { options: specialtyOptions ?? [], selected: patient.private_specialties } : undefined,
  }));

  const insurers: InsurerOption[] = (insurersRaw ?? []).filter((i) => !isParticularInsurerName(i.name));

  const professionals: ProfessionalRow[] = (teamRaw ?? []).map((t) => {
    const profile = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
    return {
      id: t.id,
      name: profile?.full_name ?? "—",
      disciplineLabel: profile?.discipline ?? profile?.council_type ?? "Terapeuta",
    };
  });

  const charges: ChargeRow[] = (chargesRaw ?? []).map((c) => ({
    id: c.id,
    description: c.description,
    amount: Number(c.amount),
    status: c.status as ChargeRow["status"],
    dueDateLabel: c.due_date ? fmtDate(`${c.due_date}T00:00:00`) : null,
    createdAtLabel: fmtDate(c.created_at),
  }));

  const appointments: AppointmentRow[] = (appointmentsRaw ?? []).map((a) => {
    const style = APPOINTMENT_STATUS_STYLE[a.status] ?? APPOINTMENT_STATUS_STYLE.agendada;
    return {
      id: a.id,
      dateLabel: fmtDate(a.starts_at),
      statusLabel: style.label,
      statusTagClass: style.tagClass,
    };
  });

  const documentsContent = (
    <DocumentsTable documents={mapDocumentRows(documents)} />
  );

  const whatsappHref = primaryGuardian?.phone
    ? buildWhatsappLink(primaryGuardian.phone, `Olá ${primaryGuardian.full_name}! `)
    : null;

  // Foto enviada pela família pro Mural (app/familia) — mostrada aqui pra
  // recepção reconhecer a criança presencialmente. Bucket `patient-photos` é
  // privado e sem Storage RLS, então só o client admin gera o signed URL.
  let photoUrl: string | null = null;
  if (patient.photo_storage_path) {
    try {
      const admin = createAdminClient();
      const { data: signed } = await admin.storage
        .from("patient-photos")
        .createSignedUrl(patient.photo_storage_path, SIGNED_URL_TTL_SECONDS);
      photoUrl = signed?.signedUrl ?? null;
    } catch {
      photoUrl = null;
    }
  }

  return (
    <main className="flex flex-1 flex-col">
      <PageContainer>
        <PageHeader
          title={`Cadastro e gestão · ${patient.full_name}`}
          actions={
            <Link href={`/recepcao/pacientes/${patient.id}`} className="btn btn-secondary">
              ← Ficha do paciente
            </Link>
          }
        />

        <PatientManagementPanel
          patientId={patient.id}
          fullName={patient.full_name}
          birthDate={patient.birth_date}
          birthDateLabel={patient.birth_date ? fmtDate(`${patient.birth_date}T00:00:00`) : "—"}
          phone={primaryGuardian?.phone ?? null}
          guardianId={primaryGuardian?.id ?? null}
          complaint={patient.complaint}
          cid={patient.cid}
          supportLevel={patient.support_level}
          medication={patient.medication}
          allergies={patient.allergies}
          comorbidities={patient.comorbidities}
          entrySource={patient.entry_source}
          address={{
            cep: patient.address_cep,
            logradouro: patient.address_logradouro,
            numero: patient.address_numero,
            complemento: patient.address_complemento,
            bairro: patient.address_bairro,
            cidade: patient.address_cidade,
            uf: patient.address_uf,
          }}
          isArchived={patient.status === "arquivado"}
          whatsappHref={whatsappHref}
          tags={tags}
          photoUrl={photoUrl}
          convenios={convenios}
          insurers={insurers}
          professionals={professionals}
          charges={charges}
          appointments={appointments}
          documentsContent={documentsContent}
        />

        <TeamPanel patientId={patient.id} members={teamMembers} candidates={candidates} />

        <GuardiansPanel patientId={patient.id} guardians={guardianRows} />
      </PageContainer>
    </main>
  );
}
