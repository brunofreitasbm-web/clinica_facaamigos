import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { familyGaps } from "@/lib/family-registration-pure";
import { maskCpf } from "@/lib/masks";
import { RegistrationForm } from "./registration-form";

export const dynamic = "force-dynamic";

export default async function AtualizacaoCadastralPage({ searchParams }: { searchParams: Promise<{ patient?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?perfil=familia");

  // A RLS só devolve os filhos deste responsável; ?patient= só vale se estiver na lista.
  const { data: patients } = await supabase
    .from("patients")
    .select(
      "id, full_name, birth_date, address_cep, address_logradouro, address_numero, address_complemento, address_bairro, address_cidade, address_uf, medication, allergies, comorbidities",
    )
    .order("full_name");
  const { patient: requested } = await searchParams;
  const patient = patients?.find((p) => p.id === requested) ?? patients?.[0];
  if (!patient) redirect("/familia");

  const { data: guardian } = await supabase
    .from("guardians")
    .select("*")
    .eq("patient_id", patient.id)
    .eq("profile_id", user.id)
    .maybeSingle();
  // O termo de privacidade é aceito no mural, antes de qualquer outra coisa.
  if (!guardian?.lgpd_consent_at) redirect(`/familia?patient=${patient.id}`);

  const gaps = familyGaps({
    email: guardian.email,
    cpf: guardian.cpf,
    rg: guardian.rg,
    addressCep: patient.address_cep,
    addressLogradouro: patient.address_logradouro,
    addressNumero: patient.address_numero,
    addressBairro: patient.address_bairro,
    addressCidade: patient.address_cidade,
    addressUf: patient.address_uf,
    medication: patient.medication,
    allergies: patient.allergies,
    comorbidities: patient.comorbidities,
  });
  const childName = patient.full_name.split(" ")[0];
  const readOnly = [
    ["Responsável", guardian.full_name],
    ["Telefone", guardian.phone],
    ["Criança", patient.full_name],
    ["Nascimento", patient.birth_date ? patient.birth_date.split("-").reverse().join("/") : "—"],
    ...(guardian.cpf ? [["CPF", maskCpf(guardian.cpf) ?? "—"]] : []),
    ...(guardian.rg ? [["RG", "já informado"]] : []),
  ];

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 pb-10 pt-4">
      <Link href={`/familia?patient=${patient.id}`} className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-ink">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Voltar ao mural
      </Link>
      <div>
        <h1 className="m-0 text-2xl font-semibold text-ink">Atualização cadastral</h1>
        <p className="m-0 mt-1 text-sm text-ink-soft">
          Dados de {childName}.{" "}
          {gaps.length === 0
            ? "Está tudo preenchido."
            : gaps.length === 1
              ? "Falta 1 informação."
              : `Faltam ${gaps.length} informações.`}
        </p>
        {(patients?.length ?? 0) > 1 && (
          <nav aria-label="Escolher a criança" className="mt-3 flex flex-wrap gap-2">
            {patients!.map((p) => (
              <Link
                key={p.id}
                href={`/familia/atualizacao-cadastral?patient=${p.id}`}
                aria-current={p.id === patient.id ? "page" : undefined}
                className={`btn min-h-11 text-sm ${p.id === patient.id ? "btn-secondary" : "btn-ghost"}`}
              >
                {p.full_name.split(" ")[0]}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <RegistrationForm
        key={patient.id}
        patientId={patient.id}
        gaps={gaps}
        hasSiblings={(patients?.length ?? 0) > 1}
        healthConsentAt={(guardian as { health_consent_at?: string | null }).health_consent_at ?? null}
        values={{
          email: guardian.email ?? "",
          cpf: guardian.cpf ?? "",
          rg: guardian.rg ?? "",
          address_cep: patient.address_cep ?? "",
          address_logradouro: patient.address_logradouro ?? "",
          address_numero: patient.address_numero ?? "",
          address_complemento: patient.address_complemento ?? "",
          address_bairro: patient.address_bairro ?? "",
          address_cidade: patient.address_cidade ?? "",
          address_uf: patient.address_uf ?? "",
          medication: patient.medication ?? "",
          allergies: patient.allergies ?? "",
          comorbidities: patient.comorbidities ?? "",
        }}
      />

      <section aria-labelledby="so-leitura" className="rounded-2xl border border-paper-line bg-paper-panel p-4">
        <h2 id="so-leitura" className="m-0 text-base font-semibold text-ink">
          Para corrigir, fale com a recepção
        </h2>
        <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {readOnly.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-ink-soft">{label}</dt>
              <dd className="m-0 font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
