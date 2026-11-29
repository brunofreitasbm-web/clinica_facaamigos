// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

/**
 * Devolve a sessão do telefone para `idle`. `full` também solta o fluxo e o lead
 * (oferta de avaliação, acolhimento); `keepFlow` só zera os dados coletados.
 * `onlyFlow` restringe o reset à sessão que ainda está naquele fluxo.
 */
export async function resetChatbotSession(
  client: Client,
  phone: string,
  mode: "full" | "keepFlow",
  onlyFlow?: string,
): Promise<void> {
  const patch = {
    current_step: "idle",
    ...(mode === "full" ? { flow: null, lead_id: null } : {}),
    collected_data: {},
    updated_at: new Date().toISOString(),
  };
  const query = client.from("chatbot_sessions").update(patch).eq("phone_number", phone);
  await (onlyFlow ? query.eq("flow", onlyFlow) : query);
}
