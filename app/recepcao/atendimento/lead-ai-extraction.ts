import { generateChatResponse } from "@/lib/chat-llm";
import { EMAIL_RE } from "@/lib/email-format-pure";
import { ISO_DATE } from "./lead-document-merge";
import type { ExtractedLeadInfo } from "./lead-types";

const GUARDIAN_RELATIONSHIPS = ["Mãe", "Pai", "Avó/Avô", "Tio(a)", "Responsável"];
const LEAD_ORIGINS = ["WhatsApp", "Instagram", "Google", "Indicação", "Plano de Saúde", "Outro"];

function buildSystemInstruction(currentDate: string): string {
  return `Você é um assistente de IA especialista da recepção de uma clínica de desenvolvimento infantil (terapias de neurodesenvolvimento, ABA, psicologia, fonoaudiologia, terapia ocupacional).
Analise o histórico de mensagens trocadas via WhatsApp e extraia com precisão os dados para o cadastro do paciente interessado.

Retorne um JSON estrito no seguinte formato:
{
  "fullName": "<Nome completo ou primeiro nome da criança/paciente se encontrado no chat, senão null>",
  "birthDate": "<Data de nascimento da criança no formato YYYY-MM-DD se informada, ou calculada se dada a idade (ex: se o chat fala que a criança tem 3 anos e a data atual é ${currentDate}, calcule o ano de nascimento aproximado como YYYY-01-01), senão null>",
  "guardianName": "<Nome completo ou primeiro nome do responsável (mãe, pai, etc.) se informado, senão null>",
  "guardianPhone": "<Telefone/WhatsApp do responsável, ou null>",
  "guardianEmail": "<E-mail do responsável se informado no chat, senão null>",
  "guardianRelationship": "<Um destes exatamente: 'Mãe', 'Pai', 'Avó/Avô', 'Tio(a)', 'Responsável'>",
  "origin": "<Um destes exatamente: 'WhatsApp', 'Instagram', 'Google', 'Indicação', 'Plano de Saúde', 'Outro'>",
  "chiefComplaint": "<Resumo de 1 a 2 frases da queixa principal ou motivo de procura da família (ex: suspeita de TEA, atraso na fala, indicação médica, agendamento de avaliação), senão null>"
}`;
}

function parseAiJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : {};
  }
}

function toLeadInfo(
  parsed: Record<string, unknown>,
  contactName: string | null,
  phoneFormatted: string,
): ExtractedLeadInfo {
  return {
    fullName: typeof parsed.fullName === "string" ? parsed.fullName.trim() : "",
    birthDate: ISO_DATE.test(String(parsed.birthDate ?? "").trim()) ? String(parsed.birthDate).trim() : "",
    guardianName:
      typeof parsed.guardianName === "string" && parsed.guardianName.trim() ? parsed.guardianName.trim() : contactName || "",
    guardianPhone:
      typeof parsed.guardianPhone === "string" && parsed.guardianPhone.trim() ? parsed.guardianPhone.trim() : phoneFormatted,
    guardianEmail: EMAIL_RE.test(String(parsed.guardianEmail ?? "").trim())
      ? String(parsed.guardianEmail).trim().toLowerCase()
      : "",
    guardianRelationship: GUARDIAN_RELATIONSHIPS.includes(String(parsed.guardianRelationship))
      ? String(parsed.guardianRelationship)
      : "Mãe",
    origin: LEAD_ORIGINS.includes(String(parsed.origin)) ? String(parsed.origin) : "WhatsApp",
    chiefComplaint: typeof parsed.chiefComplaint === "string" ? parsed.chiefComplaint.trim() : "",
  };
}

/** Devolve null quando a IA falha ou não responde; quem chama mantém o dado de reserva. */
export async function extractLeadFromTranscript(
  conversation: { phone_number: string; contact_name: string | null },
  transcript: string,
  phoneFormatted: string,
): Promise<ExtractedLeadInfo | null> {
  const currentDate = new Date().toISOString().slice(0, 10);
  const prompt = `Contato WhatsApp Registrado: ${conversation.contact_name || "Desconhecido"}
Telefone: ${conversation.phone_number}

Histórico da Conversa:
${transcript}`;

  try {
    const aiRes = await generateChatResponse({
      prompt,
      systemInstruction: buildSystemInstruction(currentDate),
      temperature: 0.1,
      jsonMode: true,
      feature: "pre_cadastro_conversa",
    });
    if (!aiRes.success || !aiRes.text) return null;
    return toLeadInfo(parseAiJson(aiRes.text), conversation.contact_name, phoneFormatted);
  } catch (e) {
    console.error("Erro ao extrair dados do chat com Gemini:", e);
    return null;
  }
}
