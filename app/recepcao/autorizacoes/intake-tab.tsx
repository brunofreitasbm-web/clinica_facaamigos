"use client";

import { useState } from "react";
import Link from "next/link";
import { PortalRobotPanel } from "@/app/recepcao/pacientes/pendencias/portal-robot-panel";
import type { IntakeRow } from "@/lib/autorizacoes/intake-pure";

/**
 * Aba "Cadastros novos": contatos do WhatsApp do plano do robô que já estão na etapa da guia.
 * Daqui sai a primeira guia pelo robô (o mesmo robô da Fila de entrada, alvo = rascunho). O resto
 * do caminho (resposta do plano, documentos, agendamento) continua na Fila de entrada.
 */
export function IntakeTab({ rows }: { rows: IntakeRow[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(rows[0]?.id ?? null);
  const selected = rows.find((r) => r.id === selectedId) ?? rows[0] ?? null;

  if (rows.length === 0) {
    return (
      <p className="m-0 rounded-2xl border border-paper-line-strong bg-white px-[18px] py-7 text-base text-ink-soft">
        Nenhum cadastro novo esperando a primeira guia. Os contatos do WhatsApp aparecem aqui quando os documentos estão prontos na Fila de
        entrada.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <section
        aria-label="Cadastros novos"
        className="min-w-0 flex-[1_1_340px] overflow-hidden rounded-2xl border border-paper-line-strong bg-white"
      >
        <div className="border-b border-paper-line px-[18px] py-3.5 text-sm font-bold text-ink-soft">
          Contatos novos do WhatsApp: envie a primeira guia pelo robô.
        </div>
        <ul className="m-0 list-none p-0">
          {rows.map((r) => {
            const on = selected?.id === r.id;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSelectedId(r.id)}
                  className={`block min-h-11 w-full border-0 border-b border-paper-line px-[18px] py-4 text-left ${
                    on ? "bg-[var(--color-accent-100)] shadow-[inset_0_0_0_2px_var(--color-accent)]" : "bg-white hover:bg-paper"
                  }`}
                >
                  <span className="block truncate text-[17px] font-extrabold text-ink">{r.name}</span>
                  <span
                    className={`mt-1 block text-[15px] font-semibold ${r.stepKind === "send_guide" ? "text-status-pending-text" : "text-ink-soft"}`}
                  >
                    {r.stepText}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {selected && (
        <section
          key={selected.id}
          aria-label={`Cadastro de ${selected.name}`}
          className="min-w-0 flex-[999_1_560px] rounded-2xl border border-paper-line-strong bg-white p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-paper-line pb-4">
            <div className="min-w-0">
              <h2 className="m-0 truncate text-xl font-extrabold text-ink">{selected.name}</h2>
              <p className="m-0 mt-1 text-sm text-ink-soft">
                Cadastro novo do WhatsApp
                {selected.guardian ? ` · responsável ${selected.guardian}` : ""}
                {selected.phone ? ` · ${selected.phone}` : ""}
              </p>
            </div>
            <Link
              href={`/recepcao/fila?item=${encodeURIComponent(selected.id)}`}
              className="text-sm font-bold text-ink underline-offset-2 hover:underline"
            >
              Abrir na Fila de entrada
            </Link>
          </div>

          <p className="m-0 mt-4 text-base font-semibold text-ink">{selected.stepText}</p>

          {selected.stepKind === "send_guide" && (
            <div className="mt-3 max-w-xl">
              <PortalRobotPanel target={{ kind: "draft", id: selected.draftId }} canRequest />
            </div>
          )}
          {selected.stepKind === "wait_plan" && (
            <>
              <div className="mt-3 max-w-xl">
                <PortalRobotPanel target={{ kind: "draft", id: selected.draftId }} canRequest={false} />
              </div>
              <p className="m-0 mt-3 text-sm text-ink-soft">Quando o plano responder, registre a resposta na Fila de entrada.</p>
            </>
          )}
          {selected.stepKind === "plan_more_docs" && (
            <p className="m-0 mt-3 text-sm text-ink-soft">
              O plano pediu mais documentos: peça à família pela Fila de entrada e depois reenvie a guia.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
