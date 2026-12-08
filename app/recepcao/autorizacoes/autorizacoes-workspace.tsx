"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  BOARD_TABS,
  countByTab,
  filterBoard,
  planCheckCandidates,
  requestOutcome,
  rowStep,
  shortDate,
  sortBoard,
  tabOf,
  type BoardTab,
  type BoardItem,
  type BoardLine,
  type LineStep,
} from "@/lib/autorizacoes/board-pure";
import { PortalRobotPanel } from "@/app/recepcao/pacientes/pendencias/portal-robot-panel";
import { RenewalResponseDialog, type RenewalResponsePrefill } from "@/app/recepcao/pacientes/pendencias/autorizacao-wizard";
import { isFinalSituation, planItemFor } from "@/lib/portal-robot-pure";
import { RenewDialog } from "./renew-dialog";
import { AddTherapyDialog } from "./add-therapy-dialog";
import { PatientDocuments } from "./patient-documents";
import { PatientDoctor } from "./patient-doctor";
import { cancelTherapyRequest } from "./actions";
import { CLINIC_TIMEZONE } from "@/lib/constants";

const TONE_CLASS: Record<LineStep["tone"], string> = {
  danger: "text-status-negative-text",
  warning: "text-status-pending-text",
  info: "text-ink",
  ok: "text-status-positive-text",
};

const RENEW_KINDS: ReadonlySet<LineStep["kind"]> = new Set(["renovar", "sem_guia", "plano_negou"]);

/**
 * Mestre-detalhe da área Autorizações (mesmo padrão da Fila de entrada): abas por situação, busca, lista de
 * pacientes com o próximo passo e, no detalhe, uma linha por terapia com a ação dela.
 */
export function AutorizacoesWorkspace({
  items,
  therapyNames,
  agentOnline,
  today,
  initialPatientId,
}: {
  items: BoardItem[];
  therapyNames: Record<string, string>;
  agentOnline: boolean;
  today: string;
  initialPatientId: string | null;
}) {
  // Abre em Pacientes (ou na aba do paciente pedido no link): é abrindo o paciente que se faz a solicitação.
  const [tab, setTab] = useState<BoardTab>(() => {
    const asked = items.find((i) => i.patientId === initialPatientId);
    return (asked && tabOf(asked)) || "pacientes";
  });
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialPatientId);

  const counts = useMemo(() => countByTab(items, query), [items, query]);
  const list = useMemo(() => sortBoard(filterBoard(items, query, tab), tab), [items, query, tab]);
  const group = BOARD_TABS.find((g) => g.key === tab) ?? BOARD_TABS[0];
  // Guias que o robô mandou e esperam resposta (o que ele vai conferir sozinho no portal): a mais antiga à vista.
  const waiting = useMemo(() => planCheckCandidates(items), [items]);
  const hint =
    tab === "aguardando" && waiting.length > 0
      ? `${waiting.length} ${waiting.length === 1 ? "guia enviada" : "guias enviadas"} ao plano sem resposta · a mais antiga em ${shortDate(waiting[0].sentAt.slice(0, 10))}`
      : group.hint;
  const selected = items.find((i) => i.patientId === selectedId) ?? list[0] ?? null;
  // Numa aba de trabalho, o paciente aberto pode sair dela depois de uma ação (ex.: enviado → Aguardando o plano).
  const selectedTab = selected ? tabOf(selected) : null;
  const movedTo =
    selected && tab !== "pacientes" && selectedTab !== tab
      ? (BOARD_TABS.find((g) => g.key === (selectedTab ?? "pacientes")) ?? null)
      : null;

  if (items.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Nenhum paciente do plano do robô"
        description="Quando houver pacientes com carteirinha do plano atendido pelo robô, eles aparecem aqui."
        action={{ label: "Ir para Pacientes", href: "/recepcao/pacientes" }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Áreas de autorização" className="flex flex-wrap gap-2">
          {BOARD_TABS.map((g) => {
            const on = g.key === tab;
            return (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setTab(g.key);
                  setSelectedId(null);
                }}
                className={`flex min-h-12 items-center gap-2 rounded-xl border-[1.5px] px-3 text-[15px] font-extrabold sm:gap-2.5 sm:px-[18px] sm:text-base ${
                  on ? "border-[var(--color-dark)] bg-[var(--color-dark)] text-white" : "border-paper-line-strong bg-white text-ink hover:bg-paper"
                }`}
              >
                {g.label}
                <span
                  className={`min-w-[26px] rounded-full px-2 text-center text-sm font-extrabold ${
                    on ? "bg-white text-[var(--color-dark)]" : "bg-paper-line text-ink"
                  }`}
                >
                  {counts[g.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`text-sm font-extrabold ${agentOnline ? "text-status-positive-text" : "text-ink-soft"}`}
            title={agentOnline ? "O computador do robô está ligado." : "Os pedidos esperam na fila até o computador do robô ligar."}
          >
            {agentOnline ? "● Robô ligado" : "○ Robô desligado"}
          </span>
          <label htmlFor="autorizacoes-busca" className="sr-only">
            Buscar paciente ou carteirinha
          </label>
          <div className="relative w-[320px] max-w-full">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft"
            />
            <input
              id="autorizacoes-busca"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar paciente ou carteirinha"
              className="input w-full"
              style={{ paddingLeft: "2.75rem" }}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Pacientes" className="min-w-0 flex-[1_1_340px] overflow-hidden rounded-2xl border border-paper-line-strong bg-white">
          <div className="border-b border-paper-line px-[18px] py-3.5 text-sm font-bold text-ink-soft">{hint}</div>
          {list.length === 0 ? (
            <p className="m-0 px-[18px] py-7 text-base text-ink-soft">
              {query.trim() ? "Nenhum paciente com essa busca nesta aba." : "Nada esperando o plano agora."}
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {list.map((item) => {
                const on = selected?.patientId === item.patientId;
                const others = item.lines.length - 1;
                const row = rowStep(item, tab);
                return (
                  <li key={item.patientId}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSelectedId(item.patientId)}
                      className={`block min-h-11 w-full border-0 border-b border-paper-line px-[18px] py-4 text-left ${
                        on ? "bg-[var(--color-accent-100)] shadow-[inset_0_0_0_2px_var(--color-accent)]" : "bg-white hover:bg-paper"
                      }`}
                    >
                      <span className="block truncate text-[17px] font-extrabold text-ink">{item.name}</span>
                      <span className={`mt-1 block text-[15px] font-semibold ${TONE_CLASS[row.step.tone]}`}>{row.step.text}</span>
                      {row.also ? (
                        <span className={`mt-0.5 block text-sm font-semibold ${TONE_CLASS[row.also.tone]}`}>Também: {row.also.text}</span>
                      ) : others > 0 && (
                        <span className="mt-0.5 block text-sm text-ink-soft">
                          + {others} {others === 1 ? "outra terapia" : "outras terapias"}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selected && (
          <PatientDetail
            key={selected.patientId}
            item={selected}
            therapyNames={therapyNames}
            today={today}
            movedTo={movedTo?.label ?? null}
            // Fixa a seleção antes de uma ação: o paciente muda de aba e a lista não pode trocar o detalhe aberto.
            onPin={() => setSelectedId(selected.patientId)}
          />
        )}
      </div>
    </div>
  );
}

function therapyLabel(code: string, names: Record<string, string>): string {
  return names[code] ?? `Terapia ${code}`;
}

function PatientDetail({
  item,
  therapyNames,
  today,
  movedTo,
  onPin,
}: {
  item: BoardItem;
  therapyNames: Record<string, string>;
  today: string;
  movedTo: string | null;
  onPin: () => void;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  // Terapia recém-adicionada ou renovada: o formulário do robô (um só, com todas as terapias) já abre.
  const [openRobotFor, setOpenRobotFor] = useState<string | null>(null);
  const robotTarget = openRobotFor ?? item.robotTargetId;
  const requested = (id: string) => {
    onPin();
    setOpenRobotFor(id);
    router.refresh();
  };
  const addButton = (primary: boolean) => (
    <button
      type="button"
      onClick={() => {
        onPin();
        setAdding(true);
      }}
      className={`btn ${primary ? "btn-primary" : "btn-secondary"} w-fit`}
    >
      Adicionar terapia
    </button>
  );

  return (
    <section aria-label={`Guias de ${item.name}`} className="min-w-0 flex-[999_1_560px] rounded-2xl border border-paper-line-strong bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-paper-line pb-4">
        <div className="min-w-0">
          <h2 className="m-0 truncate text-xl font-extrabold text-ink">{item.name}</h2>
          <p className="m-0 mt-1 text-sm text-ink-soft">{item.cardNumber ? `Carteirinha ${item.cardNumber}` : "Sem carteirinha no cadastro"}</p>
        </div>
        <Link href={`/recepcao/pacientes/${item.patientId}`} className="text-sm font-bold text-ink underline-offset-2 hover:underline">
          Abrir ficha
        </Link>
      </div>

      {movedTo && <p className="m-0 mt-3 text-sm font-semibold text-ink-soft">Este paciente agora está em “{movedTo}”.</p>}

      <PatientDoctor patientId={item.patientId} />

      {item.lines.length === 0 ? (
        <div className="mt-4 flex flex-col gap-2">
          <p className="m-0 text-base font-semibold text-status-negative-text">Nenhuma terapia com guia no sistema.</p>
          <p className="m-0 text-sm text-ink-soft">Adicione a terapia para pedir ao plano pelo robô, ou registre na ficha uma guia que já foi autorizada.</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            {addButton(true)}
            <Link href={`/recepcao/pacientes/${item.patientId}`} className="text-sm font-bold text-ink underline-offset-2 hover:underline">
              Registrar guia já autorizada
            </Link>
          </div>
        </div>
      ) : (
        <>
          <ul className="m-0 mt-2 flex list-none flex-col p-0">
            {item.lines.map((line) => (
              <TherapyLine
                key={line.procedureCode}
                patientName={item.name}
                line={line}
                therapy={therapyLabel(line.procedureCode, therapyNames)}
                today={today}
                onPin={onPin}
                onRequested={requested}
              />
            ))}
          </ul>
          {robotTarget && (
            <div className="mb-4 max-w-xl rounded-xl border border-paper-line-strong p-4">
              <p className="m-0 mb-2 text-base font-extrabold text-ink">Pedido ao plano</p>
              <p className="m-0 mb-3 text-sm text-ink-soft">Uma guia só, com todas as terapias pedidas acima.</p>
              <PortalRobotPanel key={robotTarget} target={{ kind: "authorization", id: robotTarget }} canRequest openForm={Boolean(openRobotFor)} />
            </div>
          )}
          <div className="mb-2">{addButton(false)}</div>
        </>
      )}

      <PatientDocuments patientId={item.patientId} today={today} />

      {adding && (
        <AddTherapyDialog
          patientId={item.patientId}
          patientName={item.name}
          therapyNames={therapyNames}
          takenCodes={item.lines.map((l) => l.procedureCode)}
          onClose={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false);
            requested(id);
          }}
        />
      )}
    </section>
  );
}

function guideSummary(line: BoardLine, today: string): string {
  const g = line.current;
  if (!g) return line.pending ? `Terapia nova · ${line.pending.sessionsAuthorized} sessões pedidas` : "Nenhuma guia anterior";
  const left = Math.max(0, g.sessionsAuthorized - g.sessionsUsed);
  const number = g.guideNumber ? `Guia ${g.guideNumber} · ` : "";
  const ended = g.status !== "ativa" || g.validTo < today;
  return `${number}${left} de ${g.sessionsAuthorized} sessões · ${ended ? "terminou" : "até"} ${shortDate(g.validTo)}`;
}

const WHEN = new Intl.DateTimeFormat("pt-BR", {
  timeZone: CLINIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** "Último pedido: 07/12/2026 às 21:36 · simulação (nada enviado)". */
function lastRequestText(line: BoardLine): string {
  const job = line.lastRequest;
  if (!job) return "Nenhum pedido pelo robô ainda";
  const [date, time] = WHEN.format(new Date(job.requestedAt)).split(", ");
  return `Último pedido: ${date} às ${time} · ${requestOutcome(job)}`;
}

/** Resposta lida no portal pelo robô → formulário "Resposta do plano" já preenchido. */
function planPrefill(line: BoardLine): RenewalResponsePrefill | undefined {
  const check = line.lastJob?.planCheck;
  if (!check || !isFinalSituation(check.situation) || !line.pending) return undefined;
  const item = planItemFor(check, line.procedureCode);
  const denied = check.situation === "negada" || check.situation === "cancelada" || !item || item.authorized <= 0 || item.canceled;
  const validTo = check.validUntil && check.validUntil < line.pending.validTo ? check.validUntil : null;
  const [date, time] = WHEN.format(new Date(check.checkedAt)).split(", ");
  const facts = [
    check.portalText,
    item ? `${item.authorized} de ${item.requested} sessões desta terapia` : "esta terapia não aparece na guia",
    check.password ? `senha ${check.password}` : null,
    check.operatorGuide ? `guia da operadora ${check.operatorGuide}` : null,
    check.validUntil ? `validade ${check.validUntil.split("-").reverse().join("/")}` : null,
  ].filter(Boolean);
  return {
    outcome: denied ? "negada" : "autorizada",
    guideNumber: check.operatorGuide ?? check.password ?? "",
    sessions: item && item.authorized > 0 ? item.authorized : null,
    validTo,
    note: `Lido no portal em ${date} às ${time}: ${facts.join(" · ")}.`,
  };
}

function TherapyLine({
  patientName,
  line,
  therapy,
  today,
  onPin,
  onRequested,
}: {
  patientName: string;
  line: BoardLine;
  therapy: string;
  today: string;
  onPin: () => void;
  /** Renovação registrada: o pedido único do robô abre com ela. */
  onRequested: (pendingId: string) => void;
}) {
  const router = useRouter();
  const [renewing, setRenewing] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [justRenewedId, setJustRenewedId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [isRemoving, startRemove] = useTransition();
  const { step } = line;
  const pendingToRemove = !justRenewedId && step.kind === "enviar_robo" ? line.pending : null;
  const remove = () => {
    if (!pendingToRemove) return;
    setRemoveError(null);
    startRemove(async () => {
      const res = await cancelTherapyRequest(pendingToRemove.id);
      if (!res.success) return setRemoveError(res.error);
      setRemoving(false);
      setDone("Tirada do pedido");
      router.refresh();
    });
  };
  // Renova a partir da guia vigente ou da última vencida/esgotada da terapia.
  const renewFrom = line.current;

  return (
    <li className="flex flex-col gap-3 border-b border-paper-line py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="m-0 text-base font-extrabold text-ink">{therapy}</p>
          <p className="m-0 mt-0.5 text-sm text-ink-soft">
            Código {line.procedureCode} · {guideSummary(line, today)}
          </p>
          <p className="m-0 mt-0.5 text-sm text-ink-soft">{lastRequestText(line)}</p>
        </div>
        <p className={`m-0 text-[15px] font-bold ${TONE_CLASS[step.tone]}`}>{done ?? step.text}</p>
      </div>

      {!justRenewedId && RENEW_KINDS.has(step.kind) && renewFrom && (
        <button
          type="button"
          onClick={() => {
            onPin();
            setRenewing(true);
          }}
          className="btn btn-secondary w-fit"
        >
          {step.kind === "plano_negou" ? "Pedir de novo" : "Renovar"}
        </button>
      )}

      {pendingToRemove && !done && (
        <div className="flex flex-wrap items-center gap-3">
          {!removing ? (
            <button
              type="button"
              onClick={() => {
                onPin();
                setRemoving(true);
              }}
              className="min-h-11 text-sm font-bold text-ink underline-offset-2 hover:underline"
            >
              Não pedir mais
            </button>
          ) : (
            <>
              <span className="text-sm font-semibold text-ink">
                {pendingToRemove.previousId || line.current ? "Desistir desta renovação?" : "Tirar esta terapia do pedido?"}
              </span>
              <button type="button" onClick={remove} disabled={isRemoving} className="btn btn-secondary">
                {isRemoving ? "Tirando…" : "Sim, não pedir"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemoving(false);
                  setRemoveError(null);
                }}
                disabled={isRemoving}
                className="min-h-11 text-sm font-bold text-ink underline-offset-2 hover:underline"
              >
                Voltar
              </button>
            </>
          )}
          {removeError && (
            <p role="alert" className="m-0 w-full text-sm font-semibold text-status-negative-text">
              {removeError}
            </p>
          )}
        </div>
      )}

      {!justRenewedId && (step.kind === "aguardando_plano" || step.kind === "plano_respondeu") && line.pending && !done && (
        <button
          type="button"
          onClick={() => {
            onPin();
            setAnswering(true);
          }}
          className={`btn ${step.kind === "plano_respondeu" ? "btn-primary" : "btn-secondary"} w-fit`}
        >
          {step.kind === "plano_respondeu" ? "Conferir e registrar" : "Registrar resposta do plano"}
        </button>
      )}

      {renewing && renewFrom && (
        <RenewDialog
          patientName={patientName}
          therapy={therapy}
          from={renewFrom}
          onClose={() => setRenewing(false)}
          onDone={(id) => {
            setRenewing(false);
            setJustRenewedId(id);
            onRequested(id);
          }}
        />
      )}

      {answering && line.pending && (
        <RenewalResponseDialog
          item={{
            patientName,
            insurerName: "",
            specialty: therapy,
            renewal: {
              id: line.pending.id,
              requestedAt: line.pending.requestedAt,
              sessionsRequested: line.pending.sessionsAuthorized,
              validFrom: line.pending.validFrom,
              validTo: line.pending.validTo,
            },
          }}
          prefill={planPrefill(line)}
          onClose={() => setAnswering(false)}
          onDone={(message) => {
            setAnswering(false);
            setDone(message);
            router.refresh();
          }}
        />
      )}
    </li>
  );
}
