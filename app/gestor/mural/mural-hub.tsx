"use client";

import { useState } from "react";
import type { MuralTab } from "@/lib/mural-supervisao-pure";
import type { MuralSupervisaoData } from "@/lib/mural-supervisao-data";
import { MuralPostagensTab } from "./mural-postagens-tab";
import { MuralEnquetesTab } from "./mural-enquetes-tab";
import { MuralNpsTab } from "./mural-nps-tab";
import { MuralEnviosTab } from "./mural-envios-tab";

type Props = {
  module: "gestor" | "supervisao";
  initialTab: MuralTab;
  data: MuralSupervisaoData;
};

export function MuralHub({ module, initialTab, data }: Props) {
  const [activeTab, setActiveTab] = useState<MuralTab>(initialTab);
  const [showPostForm, setShowPostForm] = useState(false);
  const [isPoll, setIsPoll] = useState(false);

  function selectTab(next: MuralTab) {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("aba", next);
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }
  }

  function handleCreatePoll() {
    setIsPoll(true);
    setShowPostForm(true);
    selectTab("postagens");
  }

  const tabs: { key: MuralTab; label: string; badge?: number }[] = [
    { key: "postagens", label: "Postagens" },
    { key: "enquetes", label: "Enquetes" },
    {
      key: "nps",
      label: "Avaliações (NPS)",
      badge: data.nps.pendingAlertsCount > 0 ? data.nps.pendingAlertsCount : undefined,
    },
    {
      key: "envios",
      label: "Fotos e documentos",
      badge: data.kpis.docsPendingReviewCount > 0 ? data.kpis.docsPendingReviewCount : undefined,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div
        role="tablist"
        aria-label="Seções do Mural da Família"
        className="flex flex-wrap gap-1 border-b border-divider"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              id={`mural-tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`mural-panel-${tab.key}`}
              onClick={() => selectTab(tab.key)}
              className={`flex min-h-[44px] items-center gap-2 border-b-[3px] px-4 py-2.5 text-sm font-semibold transition-colors ${
                active
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="rounded-full bg-status-negative-soft px-2 py-0.5 text-xs font-bold text-status-negative-text tabular-figure">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        id={`mural-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`mural-tab-${activeTab}`}
      >
        {activeTab === "postagens" && (
          <MuralPostagensTab
            calendarItems={data.calendarItems}
            trackItems={data.trackItems}
            defaultWhen={data.defaultWhen}
            kpis={data.kpis}
            showForm={showPostForm}
            setShowForm={setShowPostForm}
            isPoll={isPoll}
            setIsPoll={setIsPoll}
            onOpenEnquetes={() => selectTab("enquetes")}
          />
        )}

        {activeTab === "enquetes" && (
          <MuralEnquetesTab
            pollPanel={data.pollPanel}
            unpublishedPolls={data.unpublishedPolls}
            onCreatePoll={handleCreatePoll}
          />
        )}

        {activeTab === "nps" && <MuralNpsTab module={module} nps={data.nps} />}

        {activeTab === "envios" && (
          <MuralEnviosTab
            module={module}
            receivedDocs={data.receivedDocs}
            sentDocs={data.sentDocs}
            photos={data.photos}
            patients={data.patients}
            kpis={data.kpis}
          />
        )}
      </div>
    </div>
  );
}
