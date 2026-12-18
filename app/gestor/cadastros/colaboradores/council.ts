/** Conselho profissional em uma linha curta: "CRP 01/00100 · PA". Sem nada cadastrado, devolve "—". */
export function formatCouncil(c: {
  councilType: string | null;
  councilNumber: string | null;
  councilUf: string | null;
}): string {
  const registro = [c.councilType, c.councilNumber]
    .map((v) => (v ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const uf = (c.councilUf ?? "").trim();
  if (!registro) return "—";
  return uf ? `${registro} · ${uf}` : registro;
}
