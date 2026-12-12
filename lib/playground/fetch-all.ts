/**
 * O Supabase devolve no máximo 1000 linhas por consulta; as entradas de uma série
 * passam disso (200 itens x várias visitas). `page` precisa ter ordem estável.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = 1000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    // Falha de leitura não pode virar "sem notas" na conclusão.
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < size) return rows;
  }
}
