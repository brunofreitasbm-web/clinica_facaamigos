import type { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/playground/fetch-all";
import { groupFamilies, type FamilyRow, type GuardianLink } from "@/lib/family-registration-pure";

type Supa = Awaited<ReturnType<typeof createClient>>;

type Row = {
  id: string;
  registration_invited_at: string | null;
  profile_id: string | null;
  full_name: string;
  phone: string;
  email: string | null;
  cpf: string | null;
  rg: string | null;
  portal_first_login_at: string | null;
  portal_last_login_at: string | null;
  profile: { active: boolean | null } | null;
  patient: {
    id: string;
    full_name: string;
    status: string;
    address_cep: string | null;
    address_logradouro: string | null;
    address_numero: string | null;
    address_bairro: string | null;
    address_cidade: string | null;
    address_uf: string | null;
    medication: string | null;
    allergies: string | null;
    comorbidities: string | null;
  };
};

/** Uma linha por responsável. Vem de `guardians`, então inclui quem nunca entrou no portal. */
export async function getFamilyRows(supabase: Supa, clinicId: string): Promise<FamilyRow[]> {
  // portal_first_login_at / portal_last_login_at ainda não estão em lib/database.types.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const rows = await fetchAll<Row>((from, to) =>
    db
      .from("guardians")
      .select(
        "id, registration_invited_at, profile_id, full_name, phone, email, cpf, rg, portal_first_login_at, portal_last_login_at, profile:profiles!profile_id(active), patient:patients!inner(id, full_name, status, address_cep, address_logradouro, address_numero, address_bairro, address_cidade, address_uf, medication, allergies, comorbidities)",
      )
      .eq("patient.clinic_id", clinicId)
      .neq("patient.status", "interessado") // interessado ainda não é paciente
      .order("full_name")
      .order("id")
      .range(from, to),
  );

  return groupFamilies(
    rows.map(
      (r): GuardianLink => ({
        guardianId: r.id,
        invitedAt: r.registration_invited_at,
        profileId: r.profile_id,
        name: r.full_name,
        phone: r.phone,
        email: r.email,
        cpf: r.cpf,
        rg: r.rg,
        lastLoginAt: r.portal_last_login_at ?? r.portal_first_login_at,
        active: r.profile?.active ?? null,
        patient: {
          id: r.patient.id,
          name: r.patient.full_name,
          status: r.patient.status,
          address: {
            addressCep: r.patient.address_cep,
            addressLogradouro: r.patient.address_logradouro,
            addressNumero: r.patient.address_numero,
            addressBairro: r.patient.address_bairro,
            addressCidade: r.patient.address_cidade,
            addressUf: r.patient.address_uf,
          },
          medication: r.patient.medication,
          allergies: r.patient.allergies,
          comorbidities: r.patient.comorbidities,
        },
      }),
    ),
  );
}
