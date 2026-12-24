"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gamepad2, TrendingUp, TrendingDown, Minus } from "lucide-react";
import type { BonusWidgetSummary } from "@/lib/bonus-widget-actions";

const POLL_MS = 180_000;
const STORAGE_KEY = "bonus-widget-last-pct";

type Trend = "up" | "down" | "flat" | null;

const LEVEL_COLOR: Record<BonusWidgetSummary["level"], string> = {
  eliminado: "var(--color-status-negative)",
  abaixo_esperado: "var(--color-status-negative)",
  em_desenvolvimento: "var(--color-status-pending)",
  no_caminho_certo: "var(--color-status-pending)",
  quase_la: "var(--color-status-pending)",
  bonificado: "var(--color-status-positive)",
};

const TREND_LABEL: Record<Exclude<Trend, null>, string> = {
  up: "crescendo",
  down: "caindo",
  flat: "estagnado",
};

/**
 * Placar flutuante da bonificação (§ pedido do gestor: gamificar a
 * produtividade) — fica fixo no canto inferior direito em QUALQUER tela dos
 * módulos Recepção e Coordenação (montado no layout.tsx de cada um, não numa
 * página específica). Faz polling de GET
 * /api/bonus-widget pra refletir mudança de dados sem precisar de
 * F5, e guarda o último valor visto em sessionStorage pra comparar e mostrar
 * a tendência (crescendo/estagnado/caindo) mesmo depois de navegar entre
 * páginas — sem isso, cada troca de rota remontaria o componente e perderia
 * a comparação.
 */
export function BonusFloatingWidget() {
  const pathname = usePathname();
  const [summary, setSummary] = useState<BonusWidgetSummary | null>(null);
  const [trend, setTrend] = useState<Trend>(null);

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      // GET e não Server Action: o Next roda uma action por vez e o clique do operador esperaria na fila.
      let data: BonusWidgetSummary | null;
      try {
        const res = await fetch("/api/bonus-widget", { cache: "no-store" });
        // Redirecionado = o middleware recusou (sessão encerrada): mantém o que está na tela.
        if (!res.ok || res.redirected) return;
        data = await res.json();
      } catch {
        return;
      }
      if (cancelled) return;

      if (data) {
        let previousPct: number | null = null;
        try {
          const raw = window.sessionStorage.getItem(STORAGE_KEY);
          previousPct = raw != null ? Number(raw) : null;
        } catch {
          previousPct = null;
        }

        if (previousPct != null && Number.isFinite(previousPct)) {
          setTrend(data.weightedPct > previousPct ? "up" : data.weightedPct < previousPct ? "down" : "flat");
        }

        try {
          window.sessionStorage.setItem(STORAGE_KEY, String(data.weightedPct));
        } catch {
          // sessionStorage indisponível (aba privada etc.) — widget segue sem tendência.
        }
      }

      setSummary(data);
    }

    refresh();
    // Aba oculta não consulta; ao voltar a ficar visível, atualiza uma vez.
    const id = setInterval(() => {
      if (!document.hidden) refresh();
    }, POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!summary) return null;

  const isAtendimento = pathname?.startsWith("/recepcao/atendimento");
  const color = LEVEL_COLOR[summary.level];
  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus;

  return (
    <Link
      href={summary.href}
      className={`fixed bottom-5 right-5 z-30 items-center gap-2.5 rounded-full border px-4 py-2.5 shadow-lg no-underline transition-transform hover:scale-[1.03] print:hidden ${
        isAtendimento ? "hidden md:flex" : "flex"
      }`}
      style={{ background: "var(--color-surface)", borderColor: "var(--color-neutral-200)" }}
      aria-label={`Bonificação: ${summary.chipLabel}${trend ? `, ${TREND_LABEL[trend]}` : ""}. Ver detalhes.`}
    >
      <Gamepad2 size={18} style={{ color }} aria-hidden="true" />
      <span className="text-sm font-semibold text-ink">Bonificação</span>
      <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ background: color }}>
        {summary.chipLabel}
      </span>
      {trend && (
        <span className="flex items-center gap-1 text-xs font-medium text-ink-soft">
          <TrendIcon size={13} aria-hidden="true" />
          {TREND_LABEL[trend]}
        </span>
      )}
    </Link>
  );
}
