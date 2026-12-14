"use client";

import { useState } from "react";
import { NpsMetricsCards, type NpsPrevious, type ScoreDistribution } from "./nps-metrics-cards";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";
import { FamilyFeedbackPanel, type FamilyFeedbackRow } from "./family-feedback-panel";
import { NpsMessagesPanel } from "./nps-messages-panel";
import type { NpsMessageItem } from "./nps-messages-pure";
import Link from "next/link";

export function NpsTabbedView({
  avgScore,
  responseCount,
  distribution,
  combinedScore10,
  combinedResponseCount,
  monthlyAvgScore,
  monthlyResponseCount,
  satisfiedPct,
  previous,
  pendingAlertsCount,
  familyFeedback,
  npsMessages,
}: {
  avgScore: number | null;
  responseCount: number;
  distribution: ScoreDistribution[];
  combinedScore10: number | null;
  combinedResponseCount: number;
  monthlyAvgScore: number | null;
  monthlyResponseCount: number;
  satisfiedPct: number | null;
  previous: NpsPrevious;
  pendingAlertsCount: number;
  familyFeedback: FamilyFeedbackRow[];
  npsMessages: NpsMessageItem[];
}) {
  const [activeTab, setActiveTab] = useState<"externo" | "interno">("externo");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex border-b border-divider gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "externo"}
          onClick={() => setActiveTab("externo")}
          className={`flex items-center gap-2 border-b-[4px] px-5 py-3 text-sm font-semibold transition-all ${
            activeTab === "externo"
              ? "border-status-negative text-status-negative-text bg-status-negative-soft/40"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          <span>NPS & CSAT Externo</span>
          <span className="rounded-full bg-status-negative-soft px-2 py-0.5 text-xs text-status-negative-text font-medium">
            Pacientes & Famílias
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "interno"}
          onClick={() => setActiveTab("interno")}
          className={`flex items-center gap-2 border-b-[4px] px-5 py-3 text-sm font-semibold transition-all ${
            activeTab === "interno"
              ? "border-status-negative text-status-negative-text bg-status-negative-soft/40"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          <span>NPS Interno</span>
          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs text-teal-800 font-medium">
            Equipe Multidisciplinar
          </span>
        </button>
      </div>

      {activeTab === "externo" && (
        <div className="flex flex-col gap-8">
          <div className="rounded-xl border border-divider bg-surface p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-soft">
                Critérios Informativos de Avaliação Externa (Satisfação CSAT · 1 a 5 ★)
              </h3>
              <span className="text-[11px] font-medium text-ink-faint">Referência informativa</span>
            </div>
            <p className="mb-4 text-xs text-ink-faint">
              Critérios fixos avaliados continuamente via WhatsApp e Portal pelos pacientes e responsáveis.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border-l-4 border-l-status-negative border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Atendimento da Recepção</span>
                  <span className="rounded bg-status-negative-soft px-1.5 py-0.5 text-[11px] font-medium text-status-negative-text">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Cortesia, agilidade e suporte no atendimento</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-status-negative border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Evolução Terapêutica & Equipe</span>
                  <span className="rounded bg-status-negative-soft px-1.5 py-0.5 text-[11px] font-medium text-status-negative-text">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Progresso clínico e relacionamento com terapeutas</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-status-negative border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Pontualidade & Agendamento</span>
                  <span className="rounded bg-status-negative-soft px-1.5 py-0.5 text-[11px] font-medium text-status-negative-text">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Respeito aos horários e facilidade na marcação</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-status-negative border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Instalações & Conforto</span>
                  <span className="rounded bg-status-negative-soft px-1.5 py-0.5 text-[11px] font-medium text-status-negative-text">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Limpeza, acessibilidade e ambiente</p>
              </div>
            </div>
          </div>

          <NpsMetricsCards
            avgScore={avgScore}
            responseCount={responseCount}
            distribution={distribution}
            combinedScore10={combinedScore10}
            combinedResponseCount={combinedResponseCount}
            monthlyAvgScore={monthlyAvgScore}
            monthlyResponseCount={monthlyResponseCount}
            satisfiedPct={satisfiedPct}
            previous={previous}
          />

          {pendingAlertsCount > 0 && (
            <Link
              href="/supervisao"
              className="flex items-center justify-between gap-3 rounded-md border border-status-negative bg-status-negative-soft px-4 py-3 text-sm no-underline"
            >
              <span className="font-semibold text-status-negative-text">
                {pendingAlertsCount} alerta(s) de insatisfação aguardando contato
              </span>
              <span className="text-xs font-medium text-status-negative-text">Triagem e resolução ficam na Supervisão →</span>
            </Link>
          )}

          <NpsMessagesPanel items={npsMessages} />

          <FamilyFeedbackPanel items={familyFeedback} />
        </div>
      )}

      {activeTab === "interno" && (
        <div className="flex flex-col gap-8">
          {/* Banner Informativo de disparo automático e anonimato */}
          <div className="rounded-xl border border-teal-300 bg-teal-100/75 p-5">
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-chart-strong px-2 py-0.5 text-xs font-bold text-white uppercase tracking-wider">
                  Disparo automático via chatbot (WhatsApp)
                </span>
                <span className="rounded-md bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800">
                  Público: Funcionários CLT e PJ (Exclui Estagiários)
                </span>
                <span className="rounded-md bg-status-positive-soft px-2 py-0.5 text-xs font-semibold text-status-positive-text">
                  100% Anônimo & Sigiloso
                </span>
              </div>
              <h2 className="text-base font-bold text-teal-800">
                Pesquisa de Clima & Satisfação Interna (Equipe Multidisciplinar e Terapeutas)
              </h2>
              <p className="text-xs leading-relaxed text-teal-800">
                Esta avaliação tem <strong>caráter exclusivo de melhoria contínua dos processos e suporte interno</strong>. 
                O disparo é feito de forma automática no <strong>último dia útil de cada mês</strong> via chatbot do WhatsApp para o número cadastrado dos colaboradores (contratos CLT e PJ). As respostas são registradas com total garantia de anonimato.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-divider bg-surface p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-soft">
                Critérios Informativos de Avaliação Interna (Satisfação CSAT · 1 a 5 ★)
              </h3>
              <span className="text-[11px] font-medium text-ink-faint">Referência informativa</span>
            </div>
            <p className="mb-4 text-xs text-ink-faint">
              Avaliação do clima de trabalho, ferramentas e suporte fornecido pela gestão.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border-l-4 border-l-chart border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Clima Organizacional</span>
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Ambiente de trabalho, cooperação e bem-estar da equipe</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-chart border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Estrutura & Recursos</span>
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Disponibilidade de materiais, salas e equipamentos</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-chart border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Suporte da Gestão</span>
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Escuta ativa, orientações técnicas e liderança</p>
              </div>

              <div className="rounded-lg border-l-4 border-l-chart border border-divider/60 bg-neutral-100 p-3.5 select-none">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-ink">Processos & Sistemas</span>
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">CSAT 1-5 ★</span>
                </div>
                <p className="text-xs text-ink-soft">Agilidade dos fluxos internos e uso da plataforma</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            {/* Valores de exemplo fixos (a pesquisa interna ainda não grava respostas): sem histórico, sem base. */}
            <KpiCard
              className="min-w-[220px]"
              label="NPS Interno do Mês (0-10)"
              value="8.9"
              caption="78% de participação da equipe"
              comparison={computeVariation(null, null)}
            />
            <KpiCard
              className="min-w-[180px]"
              label="Clima Organizacional"
              value="4.7 ★"
              caption="Média da equipe"
              comparison={computeVariation(null, null)}
            />
            <KpiCard
              className="min-w-[180px]"
              label="Suporte da Gestão"
              value="4.5 ★"
              caption="Média da equipe"
              comparison={computeVariation(null, null)}
            />

            <div className="card min-w-[200px] flex-1">
              <span className="card-kicker">Próximo Disparo Agendado</span>
              <span className="text-base font-semibold text-status-positive-text mt-1">
                Último dia útil do mês
              </span>
              <span className="text-xs text-ink-faint">Envio automático anônimo a todos os membros</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
