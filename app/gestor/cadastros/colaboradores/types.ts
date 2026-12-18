import type { Role } from "@/lib/roles";

export type StaffRow = {
  id: string;
  fullName: string;
  email: string | null;
  cpf: string | null;
  role: Role;
  councilType: string | null;
  /** Número do registro no conselho (ex.: 01/00100) e a UF dele; vêm da ficha do Hub. */
  councilNumber: string | null;
  councilUf: string | null;
  /** ISO `yyyy-mm-dd`, como vem do Postgres e como o campo de data espera. */
  birthDate: string | null;
  active: boolean;
  isEvaluator: boolean;
  /** Habilita o colaborador a abrir o módulo /at e registrar sessão de Acompanhamento Terapêutico. */
  isAtProfessional: boolean;
  /** Terapeuta autorizado a montar o PTS (aprovação continua com supervisor/gestor). */
  canCreatePts: boolean;
  googleCalendarOptIn: boolean;
  hasSignaturePin: boolean;
  /** `grupo_ib` quando o cadastro veio do sistema de gestão de pessoas. */
  sourceSystem: string | null;
  createdAtLabel: string;
};
