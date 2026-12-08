import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { deltaLabel, percentOf } from "@/lib/particulares-pure";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Quadro "Particulares": o que a clínica atende no particular e quanto fatura. */
export async function ParticularesQuadro({ supabase, clinicId }: { supabase: SupabaseClient<Database>; clinicId: string }) {
  const [{ data: revenue }, { data: rows }] = await Promise.all([
    supabase.from("metabase_private_revenue_kpis").select("*").eq("clinic_id", clinicId).maybeSingle(),
    supabase
      .from("metabase_private_specialty_kpis")
      .select("specialty_value, specialty_label, patients, sessions_month, sessions_prev_month")
      .eq("clinic_id", clinicId)
      .order("patients", { ascending: false }),
  ]);
  if (!revenue) return null;

  const expected = Number(revenue.expected_month);
  const billed = Number(revenue.billed_month);

  return (
    <section className="card m-6" aria-labelledby="quadro-particulares">
      <h2 id="quadro-particulares" className="text-base font-bold">
        Particulares
      </h2>
      <p className="text-sm text-ink-soft">
        {revenue.patients} pacientes ({deltaLabel(Number(revenue.patients), Number(revenue.patients_prev_month))}) ·{" "}
        {money(expected)} esperado/mês · {money(billed)} faturado ({percentOf(billed, expected)}% do esperado,{" "}
        {deltaLabel(billed, Number(revenue.billed_prev_month))})
      </p>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th>Especialidade</th>
            <th>Pacientes</th>
            <th>Sessões no mês</th>
          </tr>
        </thead>
        <tbody>
          {(rows ?? []).map((r) => (
            <tr key={r.specialty_value}>
              <td>{r.specialty_label}</td>
              <td className="tabular-nums">{r.patients}</td>
              <td className="tabular-nums">
                {r.sessions_month}{" "}
                <span className="text-xs text-ink-soft">
                  {deltaLabel(Number(r.sessions_month), Number(r.sessions_prev_month))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
