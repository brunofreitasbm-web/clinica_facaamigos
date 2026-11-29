// Hooks de resolução/carga só dos testes de recepcao-actions:
// 1. `next/cache`, `next/link` etc. são subcaminhos CJS sem extensão (o Next não declara "exports"), que o
//    ESM do Node não resolve. Mapeia para o .js para o mock.module pegar.
// 2. Páginas/layout da recepção são .tsx; o Node só remove tipos de .ts. Aqui o .tsx é transpilado com o
//    próprio TypeScript do projeto (JSX automático), apenas dentro dos testes.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (/^next\/[a-z-]+$/.test(specifier)) {
    const file = resolvePath(ROOT, "node_modules", `${specifier}.js`);
    if (existsSync(file)) return nextResolve(pathToFileURL(file).href, context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  const bare = url.split("?")[0];
  if (bare.startsWith("file:") && bare.endsWith(".tsx") && !bare.includes("/node_modules/")) {
    const ts = require("typescript");
    const source = readFileSync(fileURLToPath(bare), "utf8");
    const out = ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
        isolatedModules: true,
      },
      fileName: fileURLToPath(bare),
    });
    return { format: "module", source: out.outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}
