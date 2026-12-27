// Só servidor: lê a configuração e os destaques da equipe. A RLS decide o que cada um vê.
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import {
  apurar, BADGE_KEYS, BADGES, ehBadge, ehMetrica, grupoDoPapel, somarMeses,
  type Badge, type BadgeKey, type Destaque, type Grupo, type GrupoApurado, type Item, type Medida, type Metrica, type Pessoa,
} from "./pure";

// As tabelas recognition_* ainda não estão em lib/database.types.ts (gerado depois que a migration for aplicada).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Solto = SupabaseClient<any, "public", any>;
export const clienteDestaques = async () => (await createClient()) as unknown as Solto;

export const hojeNaClinica = () => todayInTimeZone(CLINIC_TIMEZONE);

export interface Programa { ligado: boolean; inicio: string; minTarefas: number; minPontos: number; diasAviso: number }
/** Todo login de equipe ativo, com a escolha do gestor (ou o padrão) já aplicada. */
export interface Login { id: string; nome: string; grupo: Grupo; compartilhado: boolean; participa: boolean; contaComo: string | null }
export interface Configuracao { programa: Programa; metricas: Metrica[]; logins: Login[]; badges: Badge[] }

/** null = o programa ainda não foi instalado neste banco (migration não aplicada). */
export async function carregarConfiguracao(db: Solto): Promise<Configuracao | null> {
  const [s, m, p, perfis, b] = await Promise.all([
    db.from("recognition_settings").select("enabled, starts_on, min_tasks, min_score, notice_days").maybeSingle(),
    db.from("recognition_metrics").select("metric_key, role_group, enabled, weight, target_pct, limit_value").order("weight", { ascending: false }),
    db.from("recognition_people").select("profile_id, included, counts_as"),
    db.from("profiles").select("id, full_name, role, hidden_in_app").eq("active", true)
      .in("role", ["supervisor", "recepcao", "terapeuta", "faturamento"]).order("full_name"),
    db.from("recognition_badges").select("badge_key, enabled, months"),
  ]);
  if (s.error?.code === "PGRST205" || s.error?.code === "42P01") return null;
  if (s.error || m.error || p.error || perfis.error || b.error || !s.data) {
    console.error("[destaques] falha ao carregar a configuração:", s.error ?? m.error ?? p.error ?? perfis.error ?? b.error);
    throw new Error("Não foi possível carregar os Destaques. Tente de novo.");
  }
  const escolhas = new Map((p.data as { profile_id: string; included: boolean; counts_as: string | null }[]).map((x) => [x.profile_id, x]));
  return {
    programa: {
      ligado: s.data.enabled, inicio: s.data.starts_on, minTarefas: s.data.min_tasks,
      minPontos: s.data.min_score, diasAviso: s.data.notice_days,
    },
    metricas: (m.data as { metric_key: string; role_group: Grupo; enabled: boolean; weight: number | string; target_pct: number | string; limit_value: number | null }[])
      .flatMap((x) => ehMetrica(x.metric_key)
        ? [{ key: x.metric_key, grupo: x.role_group, ativa: x.enabled, peso: Number(x.weight), meta: Number(x.target_pct), prazo: x.limit_value }]
        : []),
    logins: (perfis.data as { id: string; full_name: string; role: string; hidden_in_app: boolean }[]).map((x) => ({
      id: x.id, nome: x.full_name, grupo: grupoDoPapel(x.role)!, compartilhado: x.hidden_in_app,
      participa: escolhas.get(x.id)?.included ?? !x.hidden_in_app,
      contaComo: escolhas.get(x.id)?.counts_as ?? null,
    })),
    badges: lerBadges(b.data),
  };
}

/** Na ordem de BADGES, que agrupa por função. */
const lerBadges = (linhas: unknown): Badge[] =>
  (linhas as { badge_key: string; enabled: boolean; months: number }[])
    .flatMap((x) => (ehBadge(x.badge_key) ? [{ key: x.badge_key, ativo: x.enabled, meses: x.months }] : []))
    .sort((a, b) => BADGE_KEYS.indexOf(a.key) - BADGE_KEYS.indexOf(b.key));

/** Badges já conquistados, por pessoa. Só o gestor recebe os de todo mundo. */
export async function badgesPorPessoa(db: Solto): Promise<Map<string, BadgeKey[]>> {
  const { data, error } = await db.from("recognition_awards").select("profile_id, badge_key");
  if (error) throw new Error("Não foi possível carregar os badges. Tente de novo.");
  const mapa = new Map<string, BadgeKey[]>();
  for (const x of data as { profile_id: string; badge_key: string }[]) {
    if (ehBadge(x.badge_key)) mapa.set(x.profile_id, [...(mapa.get(x.profile_id) ?? []), x.badge_key]);
  }
  return mapa;
}

export interface MeuBadge extends Badge { mes: string | null }

export interface Conquistas { badges: MeuBadge[]; mesesBons: number }

/** Badges da função da pessoa, conquistados (com o mês) ou por ganhar, e os meses bons dela. Vazio com o programa desligado. */
export async function minhasConquistas(profileId: string): Promise<Conquistas> {
  const db = await clienteDestaques();
  // A RLS só entrega à equipe o que é da própria pessoa; o gestor não tem grupo e sai antes de usar as linhas.
  const [perfil, badges, premios, bons] = await Promise.all([
    db.from("profiles").select("role").eq("id", profileId).maybeSingle(),
    db.from("recognition_badges").select("badge_key, enabled, months"),
    db.from("recognition_awards").select("badge_key, recognition_cycles!inner(month)"),
    db.from("recognition_results").select("cycle_id").eq("good_month", true),
  ]);
  const grupo = grupoDoPapel((perfil.data as { role: string } | null)?.role ?? "");
  if (!grupo || badges.error || premios.error || bons.error) return { badges: [], mesesBons: 0 };
  const ganhos = new Map((premios.data as unknown as { badge_key: string; recognition_cycles: { month: string } }[])
    .map((x) => [x.badge_key, x.recognition_cycles.month]));
  return {
    mesesBons: bons.data.length,
    badges: lerBadges(badges.data)
      .map((b) => ({ ...b, mes: ganhos.get(b.key) ?? null }))
      .filter((b) => b.mes !== null || (b.ativo && (BADGES[b.key].grupo ?? grupo) === grupo)),
  };
}

/** Para o aviso da tela inicial: badges que a pessoa ganhou no mês publicado. Nunca derruba a página. */
export async function badgesNovos(mes: string): Promise<BadgeKey[]> {
  try {
    const db = await clienteDestaques();
    const { data: eu } = await db.rpc("recognition_my_profile");
    const { data } = await db.from("recognition_awards").select("badge_key, recognition_cycles!inner(month)")
      .eq("profile_id", eu as string).eq("recognition_cycles.month", mes);
    return ((data ?? []) as { badge_key: string }[]).map((x) => x.badge_key).filter(ehBadge);
  } catch {
    return [];
  }
}

export async function programaLigado(): Promise<boolean> {
  try {
    const { data } = await (await clienteDestaques()).rpc("recognition_is_on", { p_clinic: DEV_CLINIC_ID });
    return data === true;
  } catch {
    return false;
  }
}

async function medir(db: Solto, mes: string): Promise<{ medidas: Medida[]; acessos: string[] }> {
  const { data, error } = await db.rpc("recognition_measure", { p_month: mes });
  if (error) {
    console.error("[destaques] falha ao apurar:", error);
    throw new Error("Não foi possível apurar o mês. Tente de novo.");
  }
  const linhas = data as { metric_key: string; profile_id: string | null; hits: number; total: number }[];
  return {
    medidas: linhas.flatMap((x) =>
      ehMetrica(x.metric_key) ? [{ key: x.metric_key, pessoaId: x.profile_id, certas: Number(x.hits), total: Number(x.total) }] : []),
    acessos: linhas.flatMap((x) => (x.metric_key === "acesso" && x.profile_id ? [x.profile_id] : [])),
  };
}

export interface MesApurado { grupos: GrupoApurado[]; semResposta: number }

export async function apurarMes(db: Solto, cfg: Configuracao, mes: string): Promise<MesApurado> {
  const { medidas, acessos } = await medir(db, mes);
  const pessoas: Pessoa[] = cfg.logins.filter((l) => l.participa || l.contaComo);
  return {
    grupos: apurar({ metricas: cfg.metricas, medidas, pessoas, acessos, minTarefas: cfg.programa.minTarefas, minPontos: cfg.programa.minPontos }),
    semResposta: medidas.filter((x) => x.key === "resposta" && x.pessoaId === null).reduce((s, x) => s + x.total, 0),
  };
}

export interface Publicacao { mes: string; destaques: Destaque[]; avisoAte: string }

const COLUNAS_PUBLICACAO = "month, highlights, notice_until";
const lerPublicacao = (l: { month: string; highlights: unknown; notice_until: string } | null): Publicacao | null =>
  l ? { mes: l.month, destaques: l.highlights as Destaque[], avisoAte: l.notice_until } : null;

export async function publicacaoDoMes(db: Solto, mes: string): Promise<Publicacao | null> {
  const { data, error } = await db.from("recognition_cycles").select(COLUNAS_PUBLICACAO).eq("month", mes).maybeSingle();
  if (error) throw new Error("Não foi possível carregar os destaques publicados. Tente de novo.");
  return lerPublicacao(data);
}

/**
 * Última publicação. Usada nas telas iniciais, então nunca derruba a página: em falha, ou com o programa
 * desligado (a RLS devolve vazio), é null.
 */
export const ultimaPublicacao = cache(async (): Promise<Publicacao | null> => {
  try {
    const db = await clienteDestaques();
    const { data } = await db.from("recognition_cycles").select(COLUNAS_PUBLICACAO)
      .order("month", { ascending: false }).limit(1).maybeSingle();
    return lerPublicacao(data);
  } catch {
    return null;
  }
});

export interface MeuResultado { pontos: number | null; tarefas: number; posicao: number | null; concorrendo: number; itens: Item[]; anterior: number | null }

/** A nota da própria pessoa no mês e a do mês anterior. A RLS só devolve a dela (e a dos logins somados). */
export async function meuResultado(profileId: string, mes: string): Promise<MeuResultado | null> {
  const db = await clienteDestaques();
  const { data: eu } = await db.rpc("recognition_my_profile");
  const { data, error } = await db.from("recognition_results")
    .select("score, tasks, position, ranked, items, recognition_cycles!inner(month)")
    .eq("profile_id", (eu as string | null) ?? profileId)
    .in("recognition_cycles.month", [mes, somarMeses(mes, -1)]);
  if (error || !data) return null;
  const linhas = data as unknown as { score: number | string | null; tasks: number; position: number | null; ranked: number; items: Item[]; recognition_cycles: { month: string } }[];
  const atual = linhas.find((l) => l.recognition_cycles.month === mes);
  if (!atual) return null;
  const nota = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
  return {
    pontos: nota(atual.score), tarefas: atual.tasks, posicao: atual.position, concorrendo: atual.ranked, itens: atual.items,
    anterior: nota(linhas.find((l) => l !== atual)?.score),
  };
}
