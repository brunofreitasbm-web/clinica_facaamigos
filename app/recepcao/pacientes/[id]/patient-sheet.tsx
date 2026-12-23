import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { PatientIdentityBar } from "@/components/patient-identity-bar";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { getPatientIdentitySummary } from "@/lib/patient-identity";
import { pickFinancialOrFirst } from "@/lib/financial-guardian";
import { logRecordAccess } from "@/lib/record-access-log";
import { fmtDate as fmtDateShared } from "@/lib/format";
import { RegistrationSection } from "./registration-section";
import { PendenciesSection } from "./pendencies-section";
import { ScrollToSection } from "./scroll-to-section";
import { SituacaoSection, SituacaoSkeleton } from "./situacao-section";
import { OfferPrompt } from "./offer-prompt";
import { loadPatientQueue } from "../patient-queue";
import { mergePills, registrationPills } from "@/lib/patient-pills-pure";
import { registrationGaps } from "@/lib/patient-registration-gaps-pure";
import { DOCUMENT_ROW_COLUMNS } from "@/lib/patient-dossier";

const fmtDate = (iso: string | null | undefined) => fmtDateShared(iso, CLINIC_TIMEZONE);

export const dynamic = "force-dynamic";

/** Pacientes que saíram da rotina: não cobramos documento deles. */
const NO_PILLS_STATUSES = ["arquivado", "alta", "evadido", "inativo"];

export type PatientSheetSection = "pendencias" | "cadastro" | "situacao";

/**
 * Ficha do paciente (página cheia e painel lateral da lista usam este mesmo conteúdo).
 * Cadastro e pendências saem primeiro; a "Situação" (prontuário, guias, mural) chega
 * depois, em Suspense, porque quem atualiza cadastro não precisa esperar por ela.
 */
export async function PatientSheet({ id, secao }: { id: string; secao: PatientSheetSection | null }) {
  const supabase = await createClient();

  const [
    { data: patient, error: patientError },
    {
      data: { user },
    },
  ] = await Promise.all([
    supabase
      .from("patients")
      .select(
        "id, full_name, status, birth_date, evaluated_at, first_session_at, entry_source, complaint, cid, support_level, medication, allergies, comorbidities, address_cep, address_logradouro, address_numero, address_complemento, address_bairro, address_cidade, address_uf",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.auth.getUser(),
  ]);

  if (patientError) {
    console.error(`[PacientePage] Erro ao buscar paciente ${id}:`, patientError);
  }

  if (!patient) notFound();

  // Interessado ainda não é paciente: sem prontuário até o plano ser autorizado.
  if (patient.status === "interessado") redirect("/recepcao/pacientes/pendencias");

  // O registro de acesso (LGPD) continua aguardado antes de a ficha ser renderizada.
  const [, { data: informedRow }, { data: guardians }, { insurance: activeInsurance, activeAuthorization }, { data: documents }, { data: insuranceRows }, queueData] =
    await Promise.all([
      logRecordAccess(supabase, id, "prontuario", user?.id),
      // Separada da consulta principal: se falhar, a ficha abre sem a marca.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).from("patients").select("family_informed").eq("id", id).maybeSingle(),
      supabase
        .from("guardians")
        .select("id, full_name, phone, email, is_emergency_contact, is_financial")
        .eq("patient_id", id),
      getPatientIdentitySummary(supabase, id),
      // RLS de `documents` decide sozinha o que aparece por papel.
      supabase
        .from("documents")
        .select(DOCUMENT_ROW_COLUMNS)
        .eq("patient_id", id)
        .order("uploaded_at", { ascending: false }),
      supabase.from("patient_insurance").select("insurer_id, is_private").eq("patient_id", id),
      loadPatientQueue(supabase, id, user?.id ?? null),
    ]);
  const healthPlans = (insuranceRows ?? []).filter((r) => !r.is_private);

  const primaryGuardian = pickFinancialOrFirst(guardians) ?? null;
  const emergencyGuardian = (guardians ?? []).find((g) => g.is_emergency_contact) ?? primaryGuardian;
  const planName = activeInsurance?.insurerName ?? "";
  const hasPlan = (insuranceRows ?? []).length > 0 || Boolean(planName);
  const gaps = Array.from(
    registrationGaps({
      birthDate: patient.birth_date,
      phone: primaryGuardian?.phone,
      email: primaryGuardian?.email,
      addressCep: patient.address_cep,
      addressLogradouro: patient.address_logradouro,
      addressNumero: patient.address_numero,
      addressBairro: patient.address_bairro,
      addressCidade: patient.address_cidade,
      addressUf: patient.address_uf,
      cid: patient.cid,
      complaint: patient.complaint,
      supportLevel: patient.support_level,
      comorbidities: patient.comorbidities,
      medication: patient.medication,
      allergies: patient.allergies,
      hasPlan,
      hasEmergencyContact: Boolean(emergencyGuardian),
    }),
  );

  // Contato do WhatsApp ainda pendente vale a leitura dele; sem contato, cadastro e documentos do paciente.
  const docCategories = ((documents ?? []) as unknown as { category: string }[]).map((d) => d.category);
  const cadastroPills = queueData.leadPills.length
    ? queueData.leadPills
    : NO_PILLS_STATUSES.includes(patient.status ?? "")
      ? []
      : registrationPills({
          docCategories,
          guardianEmails: (guardians ?? []).map((g) => g.email),
          insurancePrivateFlags: (insuranceRows ?? []).map((r) => Boolean(r.is_private)),
        });
  const pills = mergePills(queueData.queuePills, cadastroPills);

  return (
    <div className="space-y-6">
      {!["arquivado", "alta", "evadido", "inativo"].includes(patient.status ?? "") && (
        <Suspense fallback={null}>
          <OfferPrompt patientId={patient.id} fullName={patient.full_name} />
        </Suspense>
      )}
      <RegistrationSection
        patientId={patient.id}
        fullName={patient.full_name}
        birthDate={patient.birth_date}
        birthLabel={patient.birth_date ? fmtDate(`${patient.birth_date}T00:00:00`) : null}
        complaint={patient.complaint}
        cid={patient.cid}
        supportLevel={patient.support_level}
        medication={patient.medication}
        allergies={patient.allergies}
        comorbidities={patient.comorbidities}
        entrySource={patient.entry_source}
        familyInformed={informedRow?.family_informed ?? null}
        address={{
          cep: patient.address_cep,
          logradouro: patient.address_logradouro,
          numero: patient.address_numero,
          complemento: patient.address_complemento,
          bairro: patient.address_bairro,
          cidade: patient.address_cidade,
          uf: patient.address_uf,
        }}
        guardian={
          primaryGuardian
            ? { id: primaryGuardian.id, name: primaryGuardian.full_name, phone: primaryGuardian.phone, email: primaryGuardian.email }
            : null
        }
        emergency={emergencyGuardian ? { name: emergencyGuardian.full_name, phone: emergencyGuardian.phone } : null}
        otherGuardians={(guardians ?? [])
          .filter((g) => g.id !== emergencyGuardian?.id && !g.is_emergency_contact)
          .map((g) => ({ id: g.id, name: g.full_name }))}
        gaps={gaps}
        kicker={[
          activeInsurance?.insurerName ?? "Particular",
          activeAuthorization?.guideNumber ? `guia ${activeAuthorization.guideNumber}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        planNode={
          <PatientIdentityBar
            patientId={id}
            patientName={patient.full_name}
            insurance={
              activeInsurance
                ? { insurerName: activeInsurance.insurerName, cardNumber: activeInsurance.cardNumber, badgeColor: activeInsurance.badgeColor }
                : null
            }
            emergencyContact={null}
            variant="plan"
          />
        }
        initialEditing={secao === "cadastro"}
        gestaoHref={`/recepcao/pacientes/${patient.id}/gestao`}
        novaSessaoHref={`/recepcao#nova-sessao:${patient.id}`}
      />

      <PendenciesSection patientId={patient.id} pills={pills} panels={queueData.panels} />

      <section id="situacao" className="scroll-mt-6 space-y-3">
        <h2 className="m-0 text-base font-semibold text-ink">Situação do paciente</h2>
        <Suspense fallback={<SituacaoSkeleton />}>
          <SituacaoSection
            patient={patient}
            userId={user?.id ?? null}
            guardians={guardians}
            activeInsurance={activeInsurance}
            activeAuthorization={activeAuthorization}
            healthPlans={healthPlans}
            documents={documents}
          />
        </Suspense>
      </section>

      <ScrollToSection id={secao} />
    </div>
  );
}
