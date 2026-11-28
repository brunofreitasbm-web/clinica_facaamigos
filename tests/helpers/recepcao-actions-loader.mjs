// Hook de resolução só dos testes de recepcao-actions: `next/cache` etc. são subcaminhos CJS sem extensão
// (o Next não declara "exports"), que o ESM do Node não resolve. Mapeia para o .js para o mock.module pegar.
import { existsSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "..");

export async function resolve(specifier, context, nextResolve) {
  if (/^next\/[a-z-]+$/.test(specifier)) {
    const file = resolvePath(ROOT, "node_modules", `${specifier}.js`);
    if (existsSync(file)) return nextResolve(pathToFileURL(file).href, context);
  }
  return nextResolve(specifier, context);
}
