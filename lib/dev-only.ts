// lib/dev-only.ts
//
// Recursos de demonstração/simulação (documento demo, paciente fictício, horários simulados) só podem
// existir fora de produção. Pura, para testar sem Next.
export function isDevEnvironment(env: { NODE_ENV?: string } = process.env): boolean {
  return env.NODE_ENV !== "production";
}
