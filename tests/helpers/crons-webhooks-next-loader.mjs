const NEXT_SUBPATHS = new Set(["next/server", "next/cache", "next/headers", "next/navigation"]);

export async function resolve(specifier, context, nextResolve) {
  if (NEXT_SUBPATHS.has(specifier)) return nextResolve(`${specifier}.js`, context);
  return nextResolve(specifier, context);
}
