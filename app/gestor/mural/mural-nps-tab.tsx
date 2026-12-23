"use client";

import Link from "next/link";
import { NpsMetricsCards } from "@/app/gestor/nps/nps-metrics-cards";
import { NpsMessagesPanel } from "@/app/gestor/nps/nps-messages-panel";
import { FamilyFeedbackPanel } from "@/app/gestor/nps/family-feedback-panel";
import type { ExternalNpsData } from "@/lib/nps-external-data";

type Props = {
  module: "gestor" | "supervisao";
  nps: ExternalNpsData;
};

export function MuralNpsTab({ module, nps }: Props) {
  return (
    <div className="flex flex-col gap-6">
      {module === "gestor" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-sm text-ink-muted">
            Espelho das avaliações das famílias (WhatsApp + Portal &ldquo;Avalie&rdquo;).
          </p>
          <Link href="/gestor/nps" className="btn btn-secondary btn-sm min-h-[44px]">
            Abrir painel completo de NPS
          </Link>
        </div>
      )}

      {nps.pendingAlertsCount > 0 && (
        <Link
          href="/supervisao"
          className="flex min-h-[44px] flex-wrap items-center justify-between gap-3 rounded-md border border-status-negative bg-status-negative-soft px-4 py-3 text-sm no-underline"
        >
          <span className="font-semibold text-status-negative-text">
            {nps.pendingAlertsCount} alerta(s) de insatisfação aguardando contato
          </span>
          <span className="text-xs font-medium text-status-negative-text">
            {module === "gestor" ? "Triagem e resolução ficam na Supervisão →" : "Abrir triagem na Supervisão →"}
          </span>
        </Link>
      )}

      <NpsMetricsCards
        avgScore={nps.avgScore}
        responseCount={nps.responseCount}
        distribution={nps.distribution}
        combinedScore10={nps.combinedScore10}
        combinedResponseCount={nps.combinedResponseCount}
        monthlyAvgScore={nps.monthlyAvgScore}
        monthlyResponseCount={nps.monthlyResponseCount}
        satisfiedPct={nps.satisfiedPct}
        previous={nps.previous}
      />

      <NpsMessagesPanel items={nps.npsMessages} />

      <FamilyFeedbackPanel items={nps.familyFeedback} />
    </div>
  );
}
