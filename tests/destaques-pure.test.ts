// Regras dos Destaques da equipe: nota, quem concorre, quem é eleito e leitura da configuração do gestor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { apurar, BADGE_KEYS, criterioDoBadge, impedimento, proximoMarco, lerConfiguracao, somarMeses, variacao, type Medida, type Metrica, type Pessoa } from "../lib/destaques/pure.ts";

const metricas: Metrica[] = [
  { key: "resposta", grupo: "supervisao", ativa: true, peso: 50, meta: 80, prazo: 1 },
  { key: "pts", grupo: "supervisao", ativa: true, peso: 30, meta: 90, prazo: 50 },
  { key: "cadastro", grupo: "supervisao", ativa: true, peso: 20, meta: 90, prazo: 1 },
  { key: "evolucao", grupo: "terapeuta", ativa: true, peso: 50, meta: 98, prazo: 24 },
  { key: "sem_cancelamento", grupo: "terapeuta", ativa: true, peso: 50, meta: 98, prazo: 24 },
  { key: "sem_glosa", grupo: "faturamento", ativa: true, peso: 100, meta: 96, prazo: null },
];
const p = (id: string, grupo: Pessoa["grupo"] = "supervisao", contaComo: string | null = null): Pessoa => ({ id, nome: id, grupo, contaComo });
const m = (key: Medida["key"], pessoaId: string | null, certas: number, total: number): Medida => ({ key, pessoaId, certas, total });
const rodar = (pessoas: Pessoa[], medidas: Medida[], outras: Partial<Parameters<typeof apurar>[0]> = {}) =>
  apurar({ metricas, pessoas, medidas, acessos: pessoas.map((x) => x.id), minTarefas: 10, minPontos: 70, ...outras });

test("métrica sem tarefa no mês sai da conta e o peso se redistribui", () => {
  const [g] = rodar([p("a")], [m("resposta", "a", 8, 10), m("cadastro", "a", 9, 20)]);
  // resposta: 100 com peso 50; cadastro: 45/90 = 50 com peso 20 => (5000 + 1000) / 70
  assert.equal(g.pessoas[0].pontos, 85.7);
  assert.equal(g.pessoas[0].tarefas, 30);
});

test("passar da meta não rende mais que 100", () => {
  assert.equal(rodar([p("a")], [m("resposta", "a", 10, 10)])[0].pessoas[0].pontos, 100);
});

test("com disputa, a maior nota é destaque; quem fez menos que o mínimo não concorre", () => {
  const [g] = rodar([p("a"), p("b"), p("c")], [m("resposta", "a", 14, 20), m("resposta", "b", 12, 20), m("resposta", "c", 5, 5)]);
  assert.deepEqual(g.destaques.map((d) => [d.pessoaId, d.tipo]), [["a", "destaque"]]);
  assert.deepEqual(g.pessoas.map((x) => [x.id, x.posicao]), [["a", 1], ["b", 2], ["c", null]]);
  assert.equal(g.concorrendo, 2);
  assert.equal(g.destaques[0].motivo, "70% das famílias que pediram atendente respondidas em até 1 hora");
});

test("ninguém é destaque abaixo da nota mínima; empate no topo elege todos", () => {
  assert.deepEqual(rodar([p("a"), p("b")], [m("resposta", "a", 2, 20), m("resposta", "b", 1, 20)])[0].destaques, []);
  const [g] = rodar([p("a"), p("b")], [m("resposta", "a", 16, 20), m("resposta", "b", 16, 20)]);
  assert.deepEqual(g.destaques.map((d) => d.pessoaId), ["a", "b"]);
});

test("sozinha na função não há vencedor: só aparece se cumprir todas as metas", () => {
  const terapeuta = [p("t", "terapeuta")];
  const bate = rodar(terapeuta, [m("evolucao", "t", 20, 20), m("sem_cancelamento", "t", 20, 20)])[2];
  assert.deepEqual(bate.destaques.map((d) => d.tipo), ["meta"]);
  const quase = rodar(terapeuta, [m("evolucao", "t", 19, 20), m("sem_cancelamento", "t", 20, 20)])[2];
  assert.deepEqual(quase.destaques, []);
  assert.equal(quase.pessoas[0].tarefas, 20, "mesma sessão não conta duas vezes");
});

test("dois logins da mesma pessoa somam num só", () => {
  const [g] = rodar([p("a"), p("a2", "supervisao", "a")], [m("resposta", "a", 4, 5), m("resposta", "a2", 6, 10)]);
  assert.equal(g.pessoas.length, 1);
  assert.deepEqual([g.pessoas[0].itens[0].certas, g.pessoas[0].itens[0].total], [10, 15]);
});

test("família sem resposta e tarefa de quem não participa não entram na nota", () => {
  const [g] = rodar([p("a")], [m("resposta", "a", 10, 10), m("resposta", null, 0, 30), m("resposta", "gestor", 1, 50)]);
  assert.equal(g.pessoas[0].tarefas, 10);
});

test("faturamento usa o número da área para quem participa", () => {
  const g = rodar([p("f", "faturamento")], [m("sem_glosa", null, 98, 100)])[3];
  assert.equal(g.destaques[0]?.pessoaId, "f");
});

test("métrica desligada ou com peso zero não conta", () => {
  const so = metricas.map((x) => ({ ...x, ativa: x.key === "cadastro" }));
  const [g] = rodar([p("a")], [m("resposta", "a", 0, 50), m("cadastro", "a", 10, 10)], { metricas: so });
  assert.deepEqual(g.pessoas[0].itens.map((i) => i.key), ["cadastro"]);
});

test("impedimento: desligado, antes do início, mês aberto, sem destaque e liberado", () => {
  const base = { ligado: true, inicio: "2027-01-01", mes: "2027-01-01", hoje: "2027-02-03", destaques: 1 };
  assert.equal(impedimento(base), null);
  assert.match(impedimento({ ...base, ligado: false })!, /desligado/);
  assert.match(impedimento({ ...base, mes: "2026-12-01" })!, /começa em janeiro de 2027/);
  assert.match(impedimento({ ...base, hoje: "2027-01-31" })!, /a partir de 01\/02\/2027/);
  assert.match(impedimento({ ...base, destaques: 0 })!, /mínimo/);
});

test("somarMeses vira o ano e variacao compara com o mês anterior", () => {
  assert.equal(somarMeses("2027-01-01", -1), "2026-12-01");
  assert.equal(variacao(80, 72.5)?.texto, "7,5 pontos acima do mês anterior");
  assert.equal(variacao(80, 81)?.texto, "1 ponto abaixo do mês anterior");
  assert.equal(variacao(80, null), null);
});

function form(mudar: Record<string, string | null> = {}) {
  const f = new FormData();
  const campos: Record<string, string | null> = { inicio: "2027-01", min_tarefas: "10", min_pontos: "70", dias_aviso: "7", participa_a: "on" };
  for (const x of metricas) {
    campos[`ativa_${x.key}`] = "on";
    campos[`peso_${x.key}`] = String(x.peso);
    campos[`meta_${x.key}`] = String(x.meta);
    if (x.prazo) campos[`prazo_${x.key}`] = String(x.prazo);
  }
  for (const k of BADGE_KEYS) campos[`meses_${k}`] = "1";
  for (const [k, v] of Object.entries({ ...campos, ...mudar })) if (v !== null) f.set(k, v);
  return f;
}
const ler = (mudar?: Record<string, string | null>) => lerConfiguracao(form(mudar), metricas, ["a", "b", "c"]);

test("lerConfiguracao aceita o formulário do gestor, com vírgula decimal", () => {
  const r = ler({ peso_resposta: "49,5", peso_pts: "30,5", soma_b: "a", badge_constancia: "on", meses_constancia: "3" });
  assert.ok(r.ok);
  assert.equal(r.config.metrics[0].weight, 49.5);
  assert.deepEqual(r.config.badges.filter((b) => b.enabled), [{ badge_key: "constancia", enabled: true, months: 3 }]);
  assert.deepEqual(r.config.people, [
    { profile_id: "a", included: true, counts_as: null },
    { profile_id: "b", included: false, counts_as: "a" },
    { profile_id: "c", included: false, counts_as: null },
  ]);
});

test("lerConfiguracao recusa peso que não soma 100, valores fora da faixa e soma em cadeia", () => {
  const erro = (mudar: Record<string, string | null>) => { const r = ler(mudar); return r.ok ? "" : r.erro; };
  assert.match(erro({ peso_resposta: "40" }), /somam 90/);
  assert.match(erro({ meta_pts: "0" }), /meta/);
  assert.match(erro({ prazo_evolucao: "1,5" }), /prazo/);
  assert.match(erro({ min_tarefas: "" }), /mínimo de tarefas/);
  assert.match(erro({ soma_b: "a", soma_c: "b" }), /login principal/);
  assert.match(erro({ meses_destaque: "0" }), /Destaque do Mês/);
  assert.match(erro({ badge_trilha_1: "on", badge_trilha_2: "on", meses_trilha_1: "3", meses_trilha_2: "3" }), /Bússola/);
  // Função inteira desligada é permitida.
  assert.equal(erro({ ativa_resposta: null, ativa_pts: null, ativa_cadastro: null }), "");
});

test("todo badge tem arte e critério com o número de meses do gestor", () => {
  for (const k of BADGE_KEYS) assert.ok(existsSync(`public/brand/badges/${k}.svg`), k);
  assert.equal(criterioDoBadge("constancia", 3), "Estar nos destaques por 3 meses seguidos");
  assert.equal(criterioDoBadge("cadastro", 1), 'Bater a meta de "Validar o pré-cadastro" em 1 mês');
});

test("a trilha aponta o próximo marco e quantos meses bons faltam", () => {
  const marco = (key: "trilha_1" | "trilha_2", meses: number, mes: string | null) => ({ key, ativo: true, meses, mes });
  assert.deepEqual(proximoMarco([marco("trilha_1", 1, "2027-01-01"), marco("trilha_2", 3, null)], 1), { key: "trilha_2", faltam: 2 });
  assert.equal(proximoMarco([marco("trilha_1", 1, "2027-01-01")], 1), null);
  assert.equal(criterioDoBadge("trilha_1", 1), "1 mês bom");
  assert.equal(criterioDoBadge("trilha_4", 9), "9 meses bons");
});

test("recepção: número da área só vira nota de quem usou o login; resposta segue por pessoa", () => {
  const recepcao: Metrica[] = [
    { key: "resposta", grupo: "recepcao", ativa: true, peso: 60, meta: 80, prazo: 1 },
    { key: "confirmacao", grupo: "recepcao", ativa: true, peso: 40, meta: 95, prazo: null },
  ];
  const medidas = [m("resposta", "r", 8, 10), m("resposta", "supervisora", 20, 20), m("confirmacao", null, 95, 100)];
  const usado = rodar([p("r", "recepcao")], medidas, { metricas: recepcao })[1].pessoas[0];
  assert.deepEqual([usado.pontos, usado.tarefas], [100, 110]);
  const semUso = rodar([p("r", "recepcao")], [m("confirmacao", null, 95, 100)], { metricas: recepcao, acessos: [] })[1];
  assert.deepEqual([semUso.pessoas[0].pontos, semUso.destaques], [null, []]);
});
