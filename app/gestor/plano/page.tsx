import { createClient } from "@/lib/supabase/server";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { todayInTimeZone } from "@/lib/timezone";
import { monthLabel } from "@/lib/finance-hub/month";
import { loadPlanData } from "@/lib/plan-indicators/data";
import { planPeriod, resolvePlanMonth, SERIES_START, shiftMonth } from "@/lib/plan-indicators/period";
import { buildIndicators } from "@/lib/plan-indicators/rules";
import { IndicatorList } from "./indicator-list";
import { PlanMonthPicker } from "./month-picker";

export const dynamic = "force-dynamic";

export default async function PlanoPage({ searchParams }: { searchParams: Promise<{ mes?: string | string[] }> }) {
  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const month = resolvePlanMonth((await searchParams).mes, today);
  const period = planPeriod(month, today);
  const data = await loadPlanData(await createClient(), period);
  const { automatic, typed } = buildIndicators({ period, ...data });

  const all = [...automatic, ...typed];
  const act = all.filter((r) => r.status === "agir").length;
  const missing = all.filter((r) => r.status === "informar").length;
  const summary = [
    act === 0 ? "Nenhum indicador pede ação" : `${act} ${act === 1 ? "indicador pede" : "indicadores pedem"} ação`,
    missing > 0 && `${missing} ${missing === 1 ? "número" : "números"} a informar`,
    period.open && period.window && `até ${period.window.end.slice(8, 10)}/${period.window.end.slice(5, 7)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const months: { value: string; label: string }[] = [];
  for (let m = today.slice(0, 7); m >= SERIES_START; m = shiftMonth(m, -1)) months.push({ value: m, label: monthLabel(m) });

  return (
    <main className="flex flex-1 flex-col pb-8">
      <PageHeader
        hideTitle
        title="Plano 2027"
        context={data.ready ? summary : "Metas ainda não ativadas"}
        actions={<PlanMonthPicker month={month} options={months} />}
      />
      <PageContainer className="gap-8">
        <IndicatorList title="Atualizados pelos sistemas" rows={automatic} month={month} />
        {data.ready && <IndicatorList title="Informados uma vez por mês" rows={typed} month={month} />}
      </PageContainer>
    </main>
  );
}
