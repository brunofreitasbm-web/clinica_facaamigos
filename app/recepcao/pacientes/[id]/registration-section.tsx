"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { EditBasicsForm, type PatientAddress } from "./gestao/edit-basics-form";
import { setEmergencyContact } from "./stage-actions";
import { GAP_CLASS, type GapKey } from "@/lib/patient-registration-gaps-pure";
import { familyMark, type HealthField } from "@/lib/family-registration-pure";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { EDIT_REGISTRATION_EVENT } from "./pendency-list";

type Props = {
  patientId: string;
  fullName: string;
  birthDate: string;
  birthLabel: string | null;
  complaint: string | null;
  cid: string | null;
  supportLevel: string | null;
  medication: string | null;
  allergies: string | null;
  comorbidities: string | null;
  entrySource: string | null;
  familyInformed: unknown;
  address: PatientAddress;
  guardian: { id: string; name: string; phone: string | null; email: string | null } | null;
  emergency: { name: string; phone: string } | null;
  otherGuardians: { id: string; name: string }[];
  gaps: GapKey[];
  /** Linha acima do nome (plano · guia). */
  kicker: string;
  /** Cartão do plano de saúde (server component: caixinha "É particular" etc.). */
  planNode: ReactNode;
  initialEditing: boolean;
  gestaoHref: string;
  novaSessaoHref: string;
};

function Item({ label, value, gap, wide, note }: { label: string; value: string | null | undefined; gap?: boolean; wide?: boolean; note?: string | null }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{label}</span>
      {gap ? (
        <p className={`m-0 mt-0.5 rounded-md border px-2 py-1 text-sm font-medium ${GAP_CLASS}`}>Falta preencher</p>
      ) : (
        <p className="m-0 mt-0.5 break-words text-sm font-medium text-ink">{value}</p>
      )}
      {note && <p className="m-0 text-xs text-ink-faint">{note}</p>}
    </div>
  );
}

function Card({ title, gapCount, children }: { title: string; gapCount: number; children: ReactNode }) {
  return (
    <div className={`rounded-xl border bg-paper p-4 shadow-2xs ${gapCount ? "border-status-negative" : "border-paper-line-strong"}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="m-0 text-xs font-bold uppercase tracking-wider text-ink-soft">{title}</h3>
        {gapCount > 0 && (
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${GAP_CLASS}`}>
            {gapCount} {gapCount === 1 ? "pendente" : "pendentes"}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3">{children}</div>
    </div>
  );
}

export function RegistrationSection(p: Props) {
  const [editing, setEditing] = useState(p.initialEditing);
  const [focusField, setFocusField] = useState<string | null>(null);
  // "Preencher" numa pendência abre a edição já no campo que falta.
  useEffect(() => {
    const onEdit = (e: Event) => {
      setFocusField((e as CustomEvent<{ field?: string }>).detail?.field ?? null);
      setEditing(true);
      document.getElementById("cadastro")?.scrollIntoView({ block: "start" });
    };
    window.addEventListener(EDIT_REGISTRATION_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_REGISTRATION_EVENT, onEdit);
  }, []);
  const [isPending, startTransition] = useTransition();
  const has = (k: GapKey) => p.gaps.includes(k);
  const byFamily = (field: HealthField) => {
    const at = familyMark(p.familyInformed, field, p[field]);
    return at ? `Informado pela família em ${new Date(at).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE, day: "2-digit", month: "2-digit" })}` : null;
  };
  const count = (...keys: GapKey[]) => keys.filter(has).length;
  const a = p.address;
  const missingAddress = (
    [
      ["CEP", a.cep],
      ["rua", a.logradouro],
      ["número", a.numero],
      ["bairro", a.bairro],
      ["cidade", a.cidade],
      ["UF", a.uf],
    ] as const
  )
    .filter(([, v]) => !v?.trim())
    .map(([l]) => l);

  return (
    <section id="cadastro" className="scroll-mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper-line pb-4">
        <div className="min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-faint">{p.kicker}</span>
          <h1 className="m-0 text-2xl font-bold text-ink">{p.fullName}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <details className="relative">
            <summary className="btn btn-ghost cursor-pointer list-none text-xs">Mais ações</summary>
            <div className="absolute right-0 z-10 mt-1 flex w-56 flex-col gap-1 rounded-lg border border-paper-line-strong bg-paper p-2 shadow-lg">
              <Link href={p.gestaoHref} className="btn btn-ghost justify-start text-xs">
                Planos de Saúde & Cobranças
              </Link>
              <Link href={p.novaSessaoHref} className="btn btn-ghost justify-start text-xs">
                + Nova sessão
              </Link>
            </div>
          </details>
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => {
              setFocusField(null);
              setEditing((v) => !v);
            }}
            className="btn btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {editing ? "Fechar edição" : "Atualizar cadastro"}
            {!editing && p.gaps.length > 0 && <span className="rounded-full bg-white/25 px-1.5">{p.gaps.length}</span>}
          </button>
        </div>
      </div>

      {editing ? (
        <EditBasicsForm
          patientId={p.patientId}
          fullName={p.fullName}
          birthDate={p.birthDate}
          phone={p.guardian?.phone ?? null}
          email={p.guardian?.email ?? null}
          guardianId={p.guardian?.id ?? null}
          complaint={p.complaint}
          cid={p.cid}
          supportLevel={p.supportLevel}
          medication={p.medication}
          allergies={p.allergies}
          comorbidities={p.comorbidities}
          entrySource={p.entrySource}
          address={p.address}
          gaps={p.gaps}
          focusField={focusField}
          onDone={() => setEditing(false)}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 2xl:grid-cols-4">
          <Card title="Criança" gapCount={count("birth_date", "cid", "support_level", "complaint")}>
            <Item label="Nascimento" value={p.birthLabel} gap={has("birth_date")} />
            <Item label="CID" value={p.cid} gap={has("cid")} />
            <Item label="Nível de suporte" value={p.supportLevel} gap={has("support_level")} />
            <Item label="Origem do contato" value={p.entrySource || "—"} />
            <Item label="Queixa principal" value={p.complaint} gap={has("complaint")} wide />
          </Card>

          <Card title="Responsável" gapCount={count("phone", "email", "emergency")}>
            <Item label="Nome" value={p.guardian?.name ?? "—"} wide />
            <Item label="Telefone" value={p.guardian?.phone} gap={has("phone")} />
            <Item label="E-mail" value={p.guardian?.email} gap={has("email")} />
            <div className="col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Contato de emergência</span>
              {p.emergency ? (
                <a href={`tel:${p.emergency.phone}`} className="mt-0.5 block text-sm font-medium text-ink">
                  📞 {p.emergency.name} · {p.emergency.phone}
                </a>
              ) : (
                <p className={`m-0 mt-0.5 rounded-md border px-2 py-1 text-sm font-medium ${GAP_CLASS}`}>Falta preencher</p>
              )}
              {p.otherGuardians.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={isPending}
                  onClick={() => startTransition(async () => void (await setEmergencyContact(p.patientId, g.id)))}
                  className="btn btn-ghost mt-1 w-full justify-start text-left text-xs"
                >
                  Definir {g.name} como emergência
                </button>
              ))}
            </div>
          </Card>

          <Card title="Endereço" gapCount={count("address")}>
            {a.logradouro || a.bairro || a.cep ? (
              <div className="col-span-2 text-sm text-ink">
                <p className="m-0 font-medium">
                  {[a.logradouro, a.numero].filter(Boolean).join(", ")}
                  {a.complemento ? ` — ${a.complemento}` : ""}
                </p>
                <p className="m-0 text-ink-soft">
                  {[a.bairro, a.cidade && a.uf ? `${a.cidade}/${a.uf}` : a.cidade || a.uf].filter(Boolean).join(" · ")}
                </p>
                {a.cep && <p className="m-0 text-ink-faint">CEP {a.cep}</p>}
              </div>
            ) : null}
            {has("address") && (
              <p className={`col-span-2 m-0 rounded-md border px-2 py-1 text-sm font-medium ${GAP_CLASS}`}>
                Falta: {missingAddress.join(", ")}
              </p>
            )}
          </Card>

          <Card title="Saúde e plano" gapCount={count("comorbidities", "medication", "allergies", "plan")}>
            <Item label="Comorbidades" value={p.comorbidities} gap={has("comorbidities")} note={byFamily("comorbidities")} wide />
            <Item label="Medicação e uso" value={p.medication} gap={has("medication")} note={byFamily("medication")} wide />
            <Item label="Alergias" value={p.allergies} gap={has("allergies")} note={byFamily("allergies")} wide />
            <div className="col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Plano de saúde</span>
              {has("plan") && (
                <p className={`m-0 mb-1 mt-0.5 rounded-md border px-2 py-1 text-sm font-medium ${GAP_CLASS}`}>
                  Falta o plano: confirme na caixinha abaixo se é particular
                </p>
              )}
              {p.planNode}
            </div>
          </Card>
        </div>
      )}
    </section>
  );
}
