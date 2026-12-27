"use client";

import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import type { Configuracao, Login } from "@/lib/destaques/dados";
import { ArteBadge } from "@/components/destaques/badge";
import { BADGES, criterioDoBadge, ehMarco, GRUPOS, METRICAS, type Badge, type Grupo, type Metrica } from "@/lib/destaques/pure";
import { salvarConfiguracao } from "../actions";

const caixa = "h-6 w-6 shrink-0 accent-[var(--color-accent)]";
const emTexto = (n: number) => String(n).replace(".", ",");
const lerPeso = (t: string) => Number(t.replace(",", ".")) || 0;

function CampoNumero({ rotulo, name, valor, onChange, sufixo }: { rotulo: string; name: string; valor: string; onChange?: (v: string) => void; sufixo: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
      {rotulo}
      <span className="flex items-center gap-2">
        <input
          name={name}
          inputMode="decimal"
          required
          autoComplete="off"
          className="input text-right"
          style={{ width: "5rem" }}
          {...(onChange ? { value: valor, onChange: (e) => onChange(e.target.value) } : { defaultValue: valor })}
        />
        <span className="whitespace-nowrap font-normal">{sufixo}</span>
      </span>
    </label>
  );
}

function MetricasDoGrupo({ grupo, titulo, metricas }: { grupo: Grupo; titulo: string; metricas: Metrica[] }) {
  const [linhas, setLinhas] = useState(() => metricas.map((m) => ({ key: m.key, ativa: m.ativa, peso: emTexto(m.peso) })));
  const mudar = (key: string, parte: { ativa?: boolean; peso?: string }) =>
    setLinhas((l) => l.map((x) => (x.key === key ? { ...x, ...parte } : x)));
  const ativas = linhas.filter((l) => l.ativa);
  const soma = Math.round(ativas.reduce((s, l) => s + lerPeso(l.peso), 0) * 100) / 100;

  return (
    <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
      <legend className="mb-2 p-0 text-base font-semibold text-ink">{titulo}</legend>
      <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
        {metricas.map((m) => {
          const linha = linhas.find((l) => l.key === m.key)!;
          const def = METRICAS[m.key];
          return (
            <li key={m.key} className="flex flex-wrap items-end gap-x-5 gap-y-3 px-4 py-3">
              <label className="flex min-h-[44px] min-w-[240px] flex-1 cursor-pointer items-center gap-3 font-semibold text-ink">
                <input type="checkbox" name={`ativa_${m.key}`} checked={linha.ativa} onChange={(e) => mudar(m.key, { ativa: e.target.checked })} className={caixa} />
                {def.label}
                {def.area && <span className="tag tag-neutral">conta para a área toda</span>}
              </label>
              {def.prazo && <CampoNumero rotulo="Prazo" name={`prazo_${m.key}`} valor={String(m.prazo ?? "")} sufixo={def.prazo} />}
              <CampoNumero rotulo="Meta" name={`meta_${m.key}`} valor={emTexto(m.meta)} sufixo="%" />
              <CampoNumero rotulo="Peso" name={`peso_${m.key}`} valor={linha.peso} onChange={(peso) => mudar(m.key, { peso })} sufixo="de 100" />
            </li>
          );
        })}
      </ul>
      <p id={`soma-${grupo}`} aria-live="polite" className={`m-0 text-sm font-semibold ${ativas.length > 0 && soma !== 100 ? "text-status-negative-text" : "text-ink-soft"}`}>
        {ativas.length === 0
          ? "Função fora do programa: nenhuma métrica ligada."
          : soma === 100
            ? "Pesos somam 100."
            : `Pesos somam ${emTexto(soma)}. ${soma < 100 ? `Faltam ${emTexto(Math.round((100 - soma) * 100) / 100)}` : `Passaram ${emTexto(Math.round((soma - 100) * 100) / 100)}`}.`}
      </p>
    </fieldset>
  );
}

function LinhaBadge({ b }: { b: Badge }) {
  const [meses, setMeses] = useState(String(b.meses));
  const n = Number(meses);
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2">
      <label className="flex min-h-[44px] min-w-[240px] flex-1 cursor-pointer items-center gap-3 text-ink">
        <input type="checkbox" name={`badge_${b.key}`} defaultChecked={b.ativo} className={caixa} />
        <ArteBadge badge={b.key} tamanho={44} />
        <span className="flex flex-col">
          <span className="font-semibold">{BADGES[b.key].nome}</span>
          <span className="text-sm text-ink-soft">{criterioDoBadge(b.key, Number.isInteger(n) && n > 0 ? n : b.meses)}</span>
        </span>
      </label>
      <CampoNumero rotulo={b.key === "constancia" ? "Meses seguidos" : ehMarco(b.key) ? "Meses bons" : "Meses para ganhar"} name={`meses_${b.key}`} valor={meses} onChange={setMeses} sufixo="" />
    </li>
  );
}

function LinhaPessoa({ l, logins }: { l: Login; logins: Login[] }) {
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2">
      <label className="flex min-h-[44px] min-w-[240px] flex-1 cursor-pointer items-center gap-3 text-ink">
        <input type="checkbox" name={`participa_${l.id}`} defaultChecked={l.participa} className={caixa} />
        <span className="font-semibold">{l.nome}</span>
        {l.compartilhado && <span className="tag tag-neutral">oculto nas listas</span>}
      </label>
      <label className="flex items-center gap-2 whitespace-nowrap text-sm text-ink-soft">
        Mesma pessoa que
        <select name={`soma_${l.id}`} defaultValue={l.contaComo ?? ""} className="input" style={{ width: "14rem" }}>
          <option value="">ninguém</option>
          {logins.filter((o) => o.id !== l.id && o.grupo === l.grupo).map((o) => <option key={o.id} value={o.id}>{o.nome}{o.compartilhado ? " (oculto)" : ""}</option>)}
        </select>
      </label>
    </li>
  );
}

export function FormConfiguracao({ cfg }: { cfg: Configuracao }) {
  const [estado, salvar, salvando] = useActionState(salvarConfiguracao, null);
  const { programa, metricas, logins, badges } = cfg;

  return (
    // onSubmit em vez de action: o React limparia os campos depois de um erro de validação.
    // noValidate: campo inválido dentro de um <details> fechado travaria o envio sem mensagem; quem valida é o servidor.
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const dados = new FormData(e.currentTarget);
        startTransition(() => salvar(dados));
      }}
      className="flex flex-col gap-8"
    >
      {GRUPOS.map((g) => <MetricasDoGrupo key={g.key} grupo={g.key} titulo={g.label} metricas={metricas.filter((m) => m.grupo === g.key)} />)}

      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-2 p-0 text-base font-semibold text-ink">Quem vira destaque</legend>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-soft">
            Primeiro mês do programa
            <input type="month" name="inicio" defaultValue={programa.inicio.slice(0, 7)} required className="input" />
          </label>
          <CampoNumero rotulo="Mínimo para concorrer" name="min_tarefas" valor={String(programa.minTarefas)} sufixo="tarefas no mês" />
          <CampoNumero rotulo="Nota mínima do destaque" name="min_pontos" valor={String(programa.minPontos)} sufixo="de 100" />
          <CampoNumero rotulo="Aviso na tela inicial por" name="dias_aviso" valor={String(programa.diasAviso)} sufixo="dias" />
        </div>
      </fieldset>

      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-ink">
          Badges ({badges.filter((b) => b.ativo).length} ligados)
        </summary>
        <div className="mt-2 flex flex-col gap-4">
          {[
            { titulo: "Trilha de 2 anos (mês bom: nota igual ou acima da nota mínima do destaque)", lista: badges.filter((b) => ehMarco(b.key)) },
            { titulo: "Badges por tarefa e por destaque", lista: badges.filter((b) => !ehMarco(b.key)) },
          ].map(({ titulo, lista }) => (
            <div key={titulo} className="flex flex-col gap-2">
              <h3 className="m-0 text-sm font-semibold text-ink-soft">{titulo}</h3>
              <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
                {lista.map((b) => <LinhaBadge key={b.key} b={b} />)}
              </ul>
            </div>
          ))}
        </div>
      </details>

      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-ink">
          Quem participa ({logins.filter((l) => l.participa && !l.contaComo).length})
        </summary>
        <div className="mt-2 flex flex-col gap-4">
          {GRUPOS.map((g) => {
            const doGrupo = logins.filter((l) => l.grupo === g.key).sort((a, b) => Number(a.compartilhado) - Number(b.compartilhado));
            return doGrupo.length === 0 ? null : (
              <div key={g.key} className="flex flex-col gap-2">
                <h3 className="m-0 text-sm font-semibold text-ink-soft">{g.label}</h3>
                <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
                  {doGrupo.map((l) => <LinhaPessoa key={l.id} l={l} logins={logins} />)}
                </ul>
              </div>
            );
          })}
        </div>
      </details>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-neutral-200 bg-canvas py-3">
        <button type="submit" className="btn btn-primary" disabled={salvando} aria-busy={salvando}>{salvando ? "Salvando…" : "Salvar configuração"}</button>
        <Link href="/gestor/destaques" className="btn btn-ghost">Voltar aos destaques</Link>
        <p role={estado && !estado.ok ? "alert" : "status"} className={`m-0 text-sm font-semibold ${estado?.ok ? "text-status-positive-text" : "text-status-negative-text"}`}>{estado?.texto}</p>
      </div>
    </form>
  );
}
