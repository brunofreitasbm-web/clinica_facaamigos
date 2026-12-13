import { CLINIC_WEBSITE } from "./clinic-identity.ts";

export function buildAnamneseNpsPayload(
  guardianName: string | null | undefined,
  patientName: string | null | undefined,
  baseUrl: string = process.env.NEXT_PUBLIC_APP_URL || CLINIC_WEBSITE
) {
  const guardianFirstName = guardianName?.trim() ? guardianName.trim().split(" ")[0] : "Responsável";
  const patientFirstName = patientName?.trim() ? patientName.trim().split(" ")[0] : "Paciente";
  const surveyUrl = `${baseUrl}/familia`;

  const messageText = `Olá, ${guardianFirstName}! Esta pesquisa vai direto para a direção do FaçaAmigos. Conte como tem sido a experiência de ${patientFirstName} com o espaço e a equipe: ${surveyUrl}`;

  return {
    guardianFirstName,
    patientFirstName,
    surveyUrl,
    messageText,
  };
}
