/** Próximo número de versão do relatório: 1 para o primeiro, depois +1 sobre o maior já emitido. */
export function nextReportVersion(lastVersion: number | null | undefined): number {
  return Number.isInteger(lastVersion) && (lastVersion as number) > 0 ? (lastVersion as number) + 1 : 1;
}

export type ReportVersionItem = {
  id: string;
  version: number;
  issuedAt: string;
  issuedByName: string;
  issuedByRole: string;
  documentId: string | null;
};

/** Jornada da criança: da versão mais antiga para a mais nova. */
export function sortReportJourney<T extends { version: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.version - b.version);
}
