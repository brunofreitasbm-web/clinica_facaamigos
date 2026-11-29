import { desiredTherapiesFromBot } from "@/lib/lead-pendencies";
import type { PendingDraftFact, PendingRegistrationDraft } from "./draft-types";

const DRAFT_FACT_LABELS: { section: string; field: string; label: string }[] = [
  { section: "patient", field: "full_name", label: "Criança" },
  { section: "patient", field: "birth_date", label: "Nascimento" },
  { section: "patient", field: "cpf", label: "CPF da criança" },
  { section: "patient", field: "cid", label: "CID" },
  { section: "patient", field: "complaint_hint", label: "Queixa" },
  { section: "guardian", field: "full_name", label: "Responsável" },
  { section: "guardian", field: "relationship", label: "Vínculo" },
  { section: "guardian", field: "phone", label: "Telefone" },
  { section: "guardian", field: "email", label: "E-mail" },
  { section: "guardian", field: "cpf", label: "CPF do responsável" },
  { section: "insurance", field: "insurer_name", label: "Plano de saúde" },
  { section: "insurance", field: "card_number", label: "Carteirinha" },
  { section: "insurance", field: "plan_name", label: "Plano" },
  { section: "authorization", field: "guide_number", label: "Guia" },
  { section: "authorization", field: "sessions_authorized", label: "Sessões autorizadas" },
  { section: "authorization", field: "valid_to", label: "Guia válida até" },
];

/**
 * Achata o JSON da extração nos pares que a recepção precisa ler de relance,
 * pulando o que veio vazio. Só leitura — a edição continua na tela de
 * validação do rascunho.
 */
export function draftFacts(extracted: unknown, bot?: unknown): PendingDraftFact[] {
  const facts: PendingDraftFact[] = [];
  const root = extracted && typeof extracted === "object" ? (extracted as Record<string, unknown>) : {};
  for (const { section, field, label } of DRAFT_FACT_LABELS) {
    const block = root[section];
    if (!block || typeof block !== "object") continue;
    const raw = (block as Record<string, unknown>)[field];
    if (raw === null || raw === undefined || raw === "") continue;
    facts.push({ label, value: String(raw) });
  }
  const therapies = desiredTherapiesFromBot(bot);
  if (therapies) facts.push({ label: "Terapias desejadas", value: therapies });
  return facts;
}

/**
 * Resumo de uma linha do item na fila. Sempre começa pelo que já está em mãos
 * (arquivos e dados), nunca por "aguardando IA": o estado da extração é um
 * detalhe no fim, porque o trabalho da recepção não depende dela.
 *
 * Sem o telefone (vai no título quando não há nome) e sem o "Faltam N: ..."
 * (o chip e as pílulas da linha já dizem o que falta — repetir aqui era ruído).
 */
export function draftDetail(d: PendingRegistrationDraft): string {
  const parts: string[] = [];
  if (d.mergedDraftsCount && d.mergedDraftsCount > 1) {
    parts.push(`unificado de ${d.mergedDraftsCount} conversas`);
  }
  parts.push(d.source === "whatsapp" ? "WhatsApp" : "Portal da família");
  parts.push(d.files.length === 1 ? "1 arquivo" : `${d.files.length} arquivos`);
  if (d.facts.length > 0) parts.push(d.facts.length === 1 ? "1 dado já lido" : `${d.facts.length} dados já lidos`);
  if (d.status === "validated") parts.push("cadastro conferido");
  else if (d.status === "failed") parts.push("leitura automática falhou — conferir manualmente");
  else if (d.status === "pending" || d.status === "processing") parts.push("leitura automática em andamento");
  return parts.join(" · ");
}
