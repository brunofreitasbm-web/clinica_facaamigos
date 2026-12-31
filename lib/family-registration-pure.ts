// "Atualização cadastral" da família: o que ela pode informar, o que está pendente e como validar.
// Puro (testado em tests/family-registration.test.ts). A lista de campos aqui e a da função
// family_update_registration (migration 20261223120000) precisam andar juntas.
import { EMAIL_RE } from "./email-format-pure.ts";
import { registrationGaps } from "./patient-registration-gaps-pure.ts";

/** Aceite específico para os dados de saúde (texto aprovado pelo dono em 23/12/2026). */
export const HEALTH_CONSENT_TEXT =
  "Autorizo a FaçaAmigos a registrar no prontuário os dados de saúde que informo sobre a criança (medicação, alergias e outras condições), usados pela equipe só para o atendimento e a segurança dela. Posso corrigir ou retirar essa autorização falando com a recepção (LGPD, Lei 13.709/2018).";

/** Gravado quando a família marca "Não tem": diferente de vazio, que significa pendente. */
export const NO_VALUE = "Não tem";

export const HEALTH_FIELDS = ["medication", "allergies", "comorbidities"] as const;
export type HealthField = (typeof HEALTH_FIELDS)[number];

export const ADDRESS_FIELDS = [
  "address_cep",
  "address_logradouro",
  "address_numero",
  "address_complemento",
  "address_bairro",
  "address_cidade",
  "address_uf",
] as const;

export type FamilyGap = "email" | "address" | HealthField | "cpf" | "rg";

export const FAMILY_GAP_LABEL: Record<FamilyGap, string> = {
  email: "e-mail",
  address: "endereço",
  medication: "medicação",
  allergies: "alergias",
  comorbidities: "outras condições de saúde",
  cpf: "CPF",
  rg: "RG",
};

/** E-mail que a pessoa realmente usa; o da conta de acesso (`@familia.clinica.local`) nunca é exibido. */
export function realEmail(email: string | null | undefined): string | null {
  const v = email?.trim();
  return v && !v.toLowerCase().endsWith("@familia.clinica.local") ? v : null;
}

export type FamilyGapsInput = {
  email?: string | null;
  cpf?: string | null;
  rg?: string | null;
  addressCep?: string | null;
  addressLogradouro?: string | null;
  addressNumero?: string | null;
  addressBairro?: string | null;
  addressCidade?: string | null;
  addressUf?: string | null;
  medication?: string | null;
  allergies?: string | null;
  comorbidities?: string | null;
};

const ORDER: FamilyGap[] = ["email", "address", "medication", "allergies", "comorbidities", "cpf", "rg"];

export function familyGaps(i: FamilyGapsInput): FamilyGap[] {
  const gaps: Set<string> = registrationGaps({
    ...i,
    email: realEmail(i.email),
    hasPlan: true,
    hasEmergencyContact: true,
  });
  if (!i.cpf?.trim()) gaps.add("cpf");
  if (!i.rg?.trim()) gaps.add("rg");
  return ORDER.filter((g) => gaps.has(g));
}

export function isValidCpf(digits: string): boolean {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len: number) => {
    let total = 0;
    for (let i = 0; i < len; i++) total += Number(digits[i]) * (len + 1 - i);
    return ((total * 10) % 11) % 10;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export type FamilyData = Partial<
  Record<
    "email" | "cpf" | "rg" | "apply_address_to_siblings" | "health_consent" | (typeof ADDRESS_FIELDS)[number] | HealthField,
    string
  >
>;

/** Só devolve os campos permitidos e preenchidos: deixar em branco não apaga nada. */
export function parseFamilyRegistration(
  raw: Record<string, unknown>,
): { ok: true; data: FamilyData } | { ok: false; errors: Record<string, string> } {
  const text = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim().slice(0, 500) : "");
  const data: FamilyData = {};
  const errors: Record<string, string> = {};

  const email = text("email").toLowerCase();
  if (email) {
    if (EMAIL_RE.test(email) && realEmail(email)) data.email = email;
    else errors.email = "Confira o e-mail. Exemplo: nome@email.com";
  }
  if (text("cpf")) {
    const cpf = text("cpf").replace(/\D/g, "");
    if (isValidCpf(cpf)) data.cpf = cpf;
    else errors.cpf = "Confira o CPF: são 11 números.";
  }
  if (text("rg")) data.rg = text("rg");

  for (const field of ADDRESS_FIELDS) {
    const value = text(field);
    if (value) data[field] = value;
  }
  if (data.address_cep) {
    data.address_cep = data.address_cep.replace(/\D/g, "");
    if (data.address_cep.length !== 8) errors.address_cep = "O CEP tem 8 números.";
  }
  if (data.address_uf) {
    data.address_uf = data.address_uf.toUpperCase();
    if (!/^[A-Z]{2}$/.test(data.address_uf)) errors.address_uf = "Use as 2 letras do estado. Exemplo: PA";
  }

  for (const field of HEALTH_FIELDS) {
    const value = raw[`${field}_none`] ? NO_VALUE : text(field);
    if (value) data[field] = value;
  }

  if (raw.siblings) data.apply_address_to_siblings = "true";
  if (raw.health_consent) data.health_consent = "true";

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, data };
}

export type FamilyInformed = Partial<Record<string, { at: string; value: string }>>;

/** Data do "Informado pela família", só enquanto o valor atual ainda é o que ela informou. */
export function familyMark(informed: unknown, field: HealthField, current: string | null | undefined): string | null {
  const entry = (informed as FamilyInformed | null | undefined)?.[field];
  return entry && current && entry.value === current ? entry.at : null;
}

export type GuardianLink = {
  profileId: string | null;
  name: string;
  phone: string;
  email: string | null;
  cpf: string | null;
  rg: string | null;
  lastLoginAt: string | null;
  active: boolean | null;
  guardianId?: string;
  invitedAt?: string | null;
  patient: {
    id: string;
    name: string;
    status?: string;
    address: Pick<
      FamilyGapsInput,
      "addressCep" | "addressLogradouro" | "addressNumero" | "addressBairro" | "addressCidade" | "addressUf"
    >;
    medication: string | null;
    allergies: string | null;
    comorbidities: string | null;
  };
};

export type FamilyRow = {
  key: string;
  profileId: string | null;
  name: string;
  phone: string;
  email: string | null;
  lastLoginAt: string | null;
  active: boolean | null;
  children: { id: string; name: string }[];
  guardianIds: string[];
  invitedAt: string | null;
  /** Alguma criança ainda em atendimento ou entrando: quem saiu não recebe convite. */
  current: boolean;
  gaps: FamilyGap[];
};

const GONE_STATUSES = ["alta", "evadido", "arquivado", "inativo"];
export const INVITE_INTERVAL_DAYS = 7;

/** Quem pode receber o convite agora: tem pendência e e-mail, acesso ativo e não foi convidado há pouco. */
export function canInvite(row: FamilyRow, now: Date): boolean {
  const recent = row.invitedAt && now.getTime() - Date.parse(row.invitedAt) < INVITE_INTERVAL_DAYS * 86_400_000;
  return row.gaps.length > 0 && !!row.email && row.active !== false && row.current && !recent;
}

/** Junta as fichas do mesmo responsável (uma por filho): mesma conta, ou mesmo telefone e nome. */
export function groupFamilies(links: GuardianLink[]): FamilyRow[] {
  const groups = new Map<string, GuardianLink[]>();
  for (const link of links) {
    const key = link.profileId ?? `${link.phone.replace(/\D/g, "")}|${link.name.trim().toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.push(link);
    else groups.set(key, [link]);
  }

  return [...groups].map(([key, group]) => {
    const first = group[0];
    const email = group.map((l) => realEmail(l.email)).find(Boolean) ?? null;
    const cpf = group.find((l) => l.cpf)?.cpf ?? null;
    const rg = group.find((l) => l.rg)?.rg ?? null;
    const gaps = new Set(
      group.flatMap((l) =>
        familyGaps({
          email,
          cpf,
          rg,
          ...l.patient.address,
          medication: l.patient.medication,
          allergies: l.patient.allergies,
          comorbidities: l.patient.comorbidities,
        }),
      ),
    );
    return {
      key,
      profileId: first.profileId,
      name: first.name,
      phone: first.phone,
      email,
      lastLoginAt: group.map((l) => l.lastLoginAt ?? "").sort().at(-1) || null,
      active: first.active,
      children: group.map((l) => ({ id: l.patient.id, name: l.patient.name })),
      guardianIds: group.flatMap((l) => (l.guardianId ? [l.guardianId] : [])),
      invitedAt: group.map((l) => l.invitedAt ?? "").sort().at(-1) || null,
      current: group.some((l) => !GONE_STATUSES.includes(l.patient.status ?? "")),
      gaps: ORDER.filter((g) => gaps.has(g)),
    };
  });
}
