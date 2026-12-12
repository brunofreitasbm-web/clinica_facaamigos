// Travas entre operadores. PURO (testado direto pelo node). As chaves também
// aparecem em supabase/migrations/20261207120000_clinic_locks.sql.

export const LOCKS = [
  {
    key: "checkin_recepcao",
    title: "Check-in antes de atender",
    effect: "Terapeuta só inicia, fecha e registra a 1ª avaliação depois da chegada marcada pela Recepção.",
    off: "O terapeuta atende direto e a chegada é registrada automaticamente.",
  },
  {
    key: "falta_automatica",
    title: "Falta automática após 20 min",
    effect: "Sessão sem check-in vira falta (não vale para 1ª avaliação).",
    off: "Ninguém leva falta pelo relógio; a Recepção decide.",
  },
  {
    key: "guia_checkout",
    title: "Guia válida no check-out",
    effect: "Sessão de plano só fecha com guia vigente e com saldo.",
    off: "A sessão fecha sem guia e fica fora do faturamento até a Recepção vincular uma.",
  },
  {
    key: "pronto_para_agendar",
    title: "“Pronto para agendar” antes da 1ª avaliação",
    effect: "Supervisão só agenda depois que a Recepção habilitar.",
    off: "Supervisão agenda sem esperar a Recepção.",
  },
  {
    key: "resposta_do_plano",
    title: "Resposta do plano antes de habilitar",
    effect: "Recepção só habilita o agendamento com autorização registrada.",
    off: "Recepção pode habilitar enquanto o plano não responde.",
  },
  {
    key: "documento_acolhimento",
    title: "Documento aprovado no acolhimento",
    effect: "Supervisão só envia horários com Laudo ou Guia aprovado.",
    off: "Supervisão envia horários sem documento aprovado.",
  },
  {
    key: "playground_ok_serie",
    title: "OK da Supervisão na Avaliação em Ambiente Naturalístico",
    effect: "Aplicador só vê a série depois do OK da Supervisão.",
    off: "Séries em rascunho já aparecem para o aplicador.",
  },
  {
    key: "disponibilidade_terapeuta",
    title: "Disponibilidade do terapeuta",
    effect: "Não marca sessão fora do horário cadastrado do terapeuta.",
    off: "Aceita na agenda manual. O calendário de 1ª avaliação e o WhatsApp seguem respeitando.",
  },
  {
    key: "expediente_feriado",
    title: "Expediente e feriados",
    effect: "Não marca sessão com a clínica fechada.",
    off: "Aceita na agenda manual. O calendário de 1ª avaliação e o WhatsApp seguem respeitando.",
  },
] as const;

export type LockKey = (typeof LOCKS)[number]["key"];

/** Sempre ativas: protegem cobrança, prontuário ou a lei. */
export const FIXED_LOCKS = [
  "Evolução só depois do check-out",
  "Plano terapêutico só após a 1ª avaliação e com metas validadas",
  "Faturamento e repasse só com evolução assinada",
  "Consentimento de imagem e senha de assinatura",
  "Ordem das etapas da guia, conflito de sala e reavaliação atrasada",
] as const;

export function isLockKey(value: string): value is LockKey {
  return LOCKS.some((lock) => lock.key === value);
}

/** Na dúvida, travado: só a presença na lista desliga. */
export function isLockOn(disabled: readonly string[], key: LockKey): boolean {
  return !disabled.includes(key);
}

/** Nova lista de travas desligadas depois de o gestor mexer em uma. */
export function nextDisabledLocks(disabled: readonly string[], key: LockKey, enabled: boolean): string[] {
  const next = new Set(disabled);
  if (enabled) next.delete(key);
  else next.add(key);
  // A falta acompanha o check-in: sem exigir chegada, o relógio daria falta a quem está sendo atendido.
  if (key === "checkin_recepcao") {
    if (enabled) next.delete("falta_automatica");
    else next.add("falta_automatica");
  }
  return [...next];
}
