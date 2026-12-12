// Utilitários para inspecionar o elemento React devolvido por um Server Component (sem renderizar).
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El => Boolean(n) && typeof n === "object" && "props" in (n as object) && "type" in (n as object);

export function walk(node: unknown, visit: (el: El) => void): void {
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, visit));
    return;
  }
  if (!isEl(node)) return;
  visit(node);
  walk(node.props.children, visit);
  // PageHeader recebe contexto e ações por props, não como filhos.
  walk(node.props.context, visit);
  walk(node.props.actions, visit);
}

/** Elementos cujo `type` é a função/componente com esse nome (ex.: "TodayAgendaList"). */
export function findByName(tree: unknown, name: string): El[] {
  const found: El[] = [];
  walk(tree, (el) => {
    if (typeof el.type === "function" && el.type.name === name) found.push(el);
  });
  return found;
}

/** Todo texto/número literal da árvore, na ordem do documento (não expande componentes). */
export function textsOf(tree: unknown): string[] {
  const out: string[] = [];
  const rec = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(rec);
    if (typeof n === "string" || typeof n === "number") return void out.push(String(n));
    if (isEl(n)) {
      rec(n.props.children);
      rec(n.props.context);
      rec(n.props.actions);
    }
  };
  rec(tree);
  return out;
}

export const joinedText = (tree: unknown) => textsOf(tree).join("");

/** Stubs de componente com nome reconhecível. */
export function stubs(...names: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of names) {
    const fn = { [name]: function () { return null; } }[name];
    out[name] = fn;
  }
  return out;
}
