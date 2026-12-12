// Navegação por teclado dos menus (padrão WAI-ARIA "menu button"). Função pura:
// o componente components/ui/menu.tsx só traduz o resultado em foco no DOM.

/** Próximo índice de foco para a tecla; `current` = -1 quando nenhum item tem foco. `null` = a tecla não navega. */
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current < 0 ? count - 1 : (current - 1 + count) % count;
  return null;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Digitar uma letra salta ao próximo item que começa com ela (a partir do atual, com volta). */
export function typeaheadIndex(labels: readonly string[], typed: string, current: number): number | null {
  const needle = fold(typed.trim());
  if (!needle || labels.length === 0) return null;
  for (let step = 1; step <= labels.length; step++) {
    const i = (Math.max(current, -1) + step) % labels.length;
    if (fold(labels[i]).startsWith(needle)) return i;
  }
  return null;
}

/** Teclas que abrem o menu a partir do gatilho; diz qual item recebe o foco. */
export function isMenuOpenKey(key: string): { focus: "first" | "last" } | null {
  if (key === "ArrowDown") return { focus: "first" };
  if (key === "ArrowUp") return { focus: "last" };
  return null;
}
