"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { apurarMes, carregarConfiguracao, clienteDestaques, hojeNaClinica } from "@/lib/destaques/dados";
import { ehMes, impedimento, lerConfiguracao } from "@/lib/destaques/pure";
import { requireStaff } from "@/lib/require-staff";

const HOME = "/gestor/destaques";
const CONFIG = `${HOME}/configuracoes`;

export type Estado = { ok: boolean; texto: string } | null;

function voltar(erro: string, mes?: string): never {
  redirect(`${HOME}?${new URLSearchParams({ ...(mes ? { mes } : {}), erro })}`);
}

/** Só o gestor mexe nos Destaques; a RLS confere de novo no banco. */
async function abrir() {
  const staff = await requireStaff(["gestor"]);
  if (!staff.ok) voltar(staff.error);
  const db = await clienteDestaques();
  const cfg = await carregarConfiguracao(db);
  if (!cfg) voltar("Os Destaques ainda não foram instalados no banco de dados.");
  return { db, cfg };
}

/** O aviso aparece nas telas iniciais e o painel nas telas de cada função. */
function atualizarTelas() {
  revalidatePath("/", "layout");
}

export async function alternarPrograma(form: FormData) {
  const { db } = await abrir();
  const ligar = form.get("ligar") === "true";
  const { data, error } = await db.from("recognition_settings")
    .update({ enabled: ligar, updated_at: new Date().toISOString() }).eq("clinic_id", DEV_CLINIC_ID).select("clinic_id");
  if (error || !data?.length) voltar(`Não foi possível ${ligar ? "ligar" : "desligar"} o programa. Tente de novo.`);
  atualizarTelas();
  redirect(HOME);
}

export async function salvarConfiguracao(_: Estado, form: FormData): Promise<Estado> {
  const { db, cfg } = await abrir();
  const lido = lerConfiguracao(form, cfg.metricas, cfg.logins.map((l) => l.id));
  if (!lido.ok) return { ok: false, texto: lido.erro };
  const grupo = new Map(cfg.logins.map((l) => [l.id, l.grupo]));
  if (lido.config.people.some((p) => p.counts_as && grupo.get(p.counts_as) !== grupo.get(p.profile_id))) {
    return { ok: false, texto: "Só dá para somar logins da mesma função." };
  }
  const { error } = await db.rpc("recognition_save_config", {
    p_settings: lido.config.settings, p_metrics: lido.config.metrics, p_people: lido.config.people, p_badges: lido.config.badges,
  });
  if (error) {
    console.error("[destaques] falha ao salvar a configuração:", error);
    return { ok: false, texto: "Não foi possível salvar. Tente de novo." };
  }
  revalidatePath(HOME);
  revalidatePath(CONFIG);
  return { ok: true, texto: "Configuração salva. Mês já publicado não muda." };
}

export async function publicarMes(form: FormData) {
  const mes = form.get("mes");
  if (!ehMes(mes)) voltar("Escolha o mês para publicar.");
  const { db, cfg } = await abrir();
  // Apura de novo no servidor: o que vale é o dado de agora, não o que estava na tela.
  const { grupos } = await apurarMes(db, cfg, mes);
  const destaques = grupos.flatMap((g) => g.destaques);
  const motivo = impedimento({ ligado: cfg.programa.ligado, inicio: cfg.programa.inicio, mes, hoje: hojeNaClinica(), destaques: destaques.length });
  if (motivo) voltar(motivo, mes);

  const { error } = await db.rpc("recognition_publish", {
    p_month: mes,
    p_highlights: destaques,
    p_results: grupos.flatMap((g) => g.pessoas.map((p) => ({
      profile_id: p.id, role_group: g.grupo, score: p.pontos, tasks: p.tarefas, position: p.posicao, ranked: g.concorrendo, items: p.itens,
    }))),
  });
  // 23505: já publicado por outra aba ou clique duplo; o resultado na tela é o mesmo.
  if (error && error.code !== "23505") {
    console.error("[destaques] falha ao publicar:", error);
    voltar("Não foi possível publicar. Tente de novo.", mes);
  }
  atualizarTelas();
  redirect(`${HOME}?mes=${mes}`);
}

export async function retirarPublicacao(form: FormData) {
  const mes = form.get("mes");
  if (!ehMes(mes)) voltar("Escolha o mês.");
  const { db } = await abrir();
  const { error } = await db.from("recognition_cycles").delete().eq("clinic_id", DEV_CLINIC_ID).eq("month", mes);
  if (error) voltar("Não foi possível retirar a publicação. Tente de novo.", mes);
  atualizarTelas();
  redirect(`${HOME}?mes=${mes}`);
}
