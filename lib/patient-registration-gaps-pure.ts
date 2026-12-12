/** Campos do cadastro que a recepção precisa conferir. Vazio = pendente (vazio não quer dizer "nenhuma"). */
export type GapKey =
  | "birth_date"
  | "phone"
  | "email"
  | "address"
  | "cid"
  | "complaint"
  | "support_level"
  | "comorbidities"
  | "medication"
  | "allergies"
  | "plan"
  | "emergency";

export type GapsInput = {
  birthDate?: string | null;
  phone?: string | null;
  email?: string | null;
  addressCep?: string | null;
  addressLogradouro?: string | null;
  addressNumero?: string | null;
  addressBairro?: string | null;
  addressCidade?: string | null;
  addressUf?: string | null;
  cid?: string | null;
  complaint?: string | null;
  supportLevel?: string | null;
  comorbidities?: string | null;
  medication?: string | null;
  allergies?: string | null;
  hasPlan: boolean;
  hasEmergencyContact: boolean;
};

const blank = (v: string | null | undefined) => !v || v.trim() === "";

export function registrationGaps(i: GapsInput): Set<GapKey> {
  const gaps = new Set<GapKey>();
  if (blank(i.birthDate)) gaps.add("birth_date");
  if (blank(i.phone)) gaps.add("phone");
  if (blank(i.email)) gaps.add("email");
  if ([i.addressCep, i.addressLogradouro, i.addressNumero, i.addressBairro, i.addressCidade, i.addressUf].some(blank)) {
    gaps.add("address");
  }
  if (blank(i.cid)) gaps.add("cid");
  if (blank(i.complaint)) gaps.add("complaint");
  if (blank(i.supportLevel)) gaps.add("support_level");
  if (blank(i.comorbidities)) gaps.add("comorbidities");
  if (blank(i.medication)) gaps.add("medication");
  if (blank(i.allergies)) gaps.add("allergies");
  if (!i.hasPlan) gaps.add("plan");
  if (!i.hasEmergencyContact) gaps.add("emergency");
  return gaps;
}

/** Classe do destaque vermelho claro (contraste AA: rose-900 sobre rose-50). */
export const GAP_CLASS = "border-status-negative bg-status-negative-soft text-status-negative-text";
