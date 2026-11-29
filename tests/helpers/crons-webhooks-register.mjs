// Registra o loader de alias do projeto mais um hook de teste: "next/server" etc. sem extensao
// (o bundler do Next resolve; o Node puro nao).
import { register } from "node:module";

register("../../scripts/alias-loader.mjs", import.meta.url);
register("./crons-webhooks-next-loader.mjs", import.meta.url);
