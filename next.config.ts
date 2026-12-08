import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Sem isso, o Turbopack sobe a árvore de pastas até achar um lockfile e
  // encontra C:\Users\bruno\package-lock.json (alheio a este projeto),
  // adota a pasta do usuário como raiz do workspace e passa a enxergar
  // `pages`/`app` de outras pastas por baixo dela — quebra build/dev com
  // "`pages` and `app` directories should be under the same folder".
  turbopack: {
    root: path.join(__dirname),
  },
  experimental: {
    // Evolução clínica precisa sobreviver a queda de conexão em atendimento
    // (PRD §6/§9.4): com isso, Server Actions em andamento (ex.: assinar
    // evolução) ficam retidas e reenviadas sozinhas quando a rede volta, em
    // vez de falhar. Ver app/manifest.ts e components/offline-banner.tsx.
    useOffline: true,
    // Cache do roteador no cliente para páginas dinâmicas (default do Next: 0s,
    // ou seja, toda troca de menu refaz a ida ao servidor). Com 30s, uma tela
    // já visitada ou pré-carregada pelo Link (prefetch) reaparece na hora ao
    // voltar ao menu. Mutações (Server Actions com revalidatePath) continuam
    // invalidando esse cache, então o dado não fica defasado depois de salvar.
    // Em desenvolvimento fica em 0: senão, ao editar uma tela e trocar de menu
    // em até 30s, o cliente mostra a versão antiga em vez do código novo.
    staleTimes: {
      dynamic: process.env.NODE_ENV === "development" ? 0 : 30,
    },
    serverActions: {
      // Default do Next é 1MB — quebra silenciosamente o upload do PDF de
      // acolhimento (uploadIntakeBatch, até 25MB) e também o upload direto
      // de documentos (uploadDocument). 26mb dá folga sobre o teto de 25MB
      // de arquivo aplicado nas próprias actions.
      bodySizeLimit: "26mb",
    },
  },
  // Arquivos do robô local vão no deploy para ele se atualizar sozinho (lib/portal-robot-agent-files.ts).
  outputFileTracingIncludes: {
    "/api/portal-robot/agent-update": ["./agente-robo/*.py", "./agente-robo/*.sh", "./agente-robo/*.bat", "./agente-robo/requirements.txt", "./agente-robo/env.exemplo"],
    "/api/portal-robot/claim": ["./agente-robo/agente.py"],
  },
  // Financeiro saiu de /gestor e virou módulo próprio: links salvos continuam abrindo.
  async redirects() {
    return [{ source: "/gestor/financeiro/:path*", destination: "/financeiro/:path*", permanent: true }];
  },
  async headers() {
    return [
      // Cabeçalhos de segurança em tudo. O X-Robots-Tag (noindex do sistema, com
      // exceção da landing pública) é posto por proxy.ts, que sabe distinguir os dois.
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ];
  },
};

export default nextConfig;
