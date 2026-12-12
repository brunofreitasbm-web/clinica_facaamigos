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
  buildOrders,
  planCheckCandidates,
  renewalCandidates,
  rowStep,
  shortDate,
  sortBoard,
  tabOf,
  tabsOf,
  type BoardTab,
  type BoardItem,
  type BoardLine,
  type BoardOrder,
  type LineStep,
  type OrderEntry,
} from "@/lib/autorizacoes/board-pure";
import { PortalRobotPanel, PortalRobotRequestDialog } from "@/app/recepcao/pacientes/pendencias/portal-robot-panel";
import { RenewalResponseDialog, type RenewalResponsePrefill } from "@/app/recepcao/pacientes/pendencias/autorizacao-wizard";
import { isFinalSituation, planItemFor } from "@/lib/portal-robot-pure";
import { PatientDocuments } from "./patient-documents";
import { PatientDoctor } from "./patient-doctor";
import { CheckNowButton } from "./check-now-button";
import { PrepareRenewalsButton } from "./prepare-renewals-button";
import { RobotHealthBanner } from "./robot-health-banner";
import { IntakeTab } from "./intake-tab";
import type { IntakeRow } from "@/lib/autorizacoes/intake-pure";
import { getDocumentUrl } from "@/app/recepcao/pacientes/[id]/documents-actions";
import { cancelTherapyRequest, undoAutoRegistration } from "./actions";
import { CLINIC_TIMEZONE } from "@/lib/constants";

const TONE_CLASS: Record<LineStep["tone"], string> = {
  danger: "text-status-negative-text",
  warning: "text-status-pending-text",
  info: "text-ink",
  ok: "text-status-positive-text",
};

/**
 * Mestre-detalhe da área Autorizações (mesmo padrão da Fila de entrada): abas por situação, busca, lista de
 * pacientes com o próximo passo e, no detalhe, os pedidos do paciente (guias e envios do robô) com as terapias de cada um.
 */
export function AutorizacoesWorkspace({
  items,
  therapyNames,
  agentOnline,
  today,
  initialPatientId,
  intake = [],
}: {
  items: BoardItem[];
  therapyNames: Record<string, string>;
  agentOnline: boolean;
  today: string;
  initialPatientId: string | null;
  /** Contatos do WhatsApp do plano na etapa da primeira guia (aba "Cadastros novos"). */
  intake?: IntakeRow[];
}) {
  // "Cadastros novos" é outra lista (contatos, não pacientes): fica ao lado das abas do quadro.
  const [view, setView] = useState<"board" | "cadastros">("board");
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
  // Pacientes com guia acabando e sem pedido: dá para preparar todas as renovações de uma vez.
  const toRenew = useMemo(() => items.filter((i) => renewalCandidates(i, today).length > 0).length, [items, today]);
  const hint =
    tab === "aguardando" && waiting.length > 0
      ? `${waiting.length} ${waiting.length === 1 ? "guia enviada" : "guias enviadas"} ao plano sem resposta · a mais antiga em ${shortDate(waiting[0].sentAt.slice(0, 10))}`
      : group.hint;
  const selected = items.find((i) => i.patientId === selectedId) ?? list[0] ?? null;
  // Numa aba de trabalho, o paciente aberto pode sair dela depois de uma ação (ex.: enviado → Aguardando o plano).
  const selectedTab = selected ? tabOf(selected) : null;
  const movedTo =
    selected && tab !== "pacientes" && !tabsOf(selected).includes(tab)
      ? (BOARD_TABS.find((g) => g.key === (selectedTab ?? "pacientes")) ?? null)
      : null;

  if (items.length === 0 && intake.length === 0) {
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
      <RobotHealthBanner />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Áreas de autorização" className="flex flex-wrap gap-2">
          {BOARD_TABS.map((g) => {
            const on = view === "board" && g.key === tab;
            return (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setView("board");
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
          {intake.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={view === "cadastros"}
              onClick={() => setView("cadastros")}
              className={`flex min-h-12 items-center gap-2 rounded-xl border-[1.5px] px-3 text-[15px] font-extrabold sm:gap-2.5 sm:px-[18px] sm:text-base ${
                view === "cadastros" ? "border-[var(--color-dark)] bg-[var(--color-dark)] text-white" : "border-paper-line-strong bg-white text-ink hover:bg-paper"
              }`}
            >
              Cadastros novos
              <span
                className={`min-w-[26px] rounded-full px-2 text-center text-sm font-extrabold ${
                  view === "cadastros" ? "bg-white text-[var(--color-dark)]" : "bg-paper-line text-ink"
                }`}
              >
                {intake.length}
              </span>
            </button>
          )}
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

      {view === "cadastros" ? (
        <IntakeTab rows={intake} />
      ) : (
      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Pacientes" className="min-w-0 flex-[1_1_340px] overflow-hidden rounded-2xl border border-paper-line-strong bg-white">
          <div className="flex flex-col gap-2 border-b border-paper-line px-[18px] py-3.5 text-sm font-bold text-ink-soft">
            {hint}
            {tab === "aguardando" && counts.aguardando > 0 && <CheckNowButton patientId={null} label="Conferir todos no portal" />}
            {tab === "pacientes" && toRenew > 0 && (
              <PrepareRenewalsButton patientIds={null} label={`Preparar renovações (${toRenew} ${toRenew === 1 ? "paciente" : "pacientes"})`} />
            )}
          </div>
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
      )}
    </div>
  );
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
  const [newOrder, setNewOrder] = useState(false);
  const orders = useMemo(() => buildOrders(item), [item]);
  // Um pedido em preparo já é o pedido novo: o botão dele envia; o de cima só aparece sem ele.
  const hasPrep = orders.some((o) => o.kind === "preparo");
  const renewals = useMemo(() => renewalCandidates(item, today), [item, today]);

  return (
    <section aria-label={`Pedidos de ${item.name}`} className="min-w-0 flex-[999_1_560px] rounded-2xl border border-paper-line-strong bg-white p-5 sm:p-6">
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

      {!hasPrep && (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <button
            type="button"
            onClick={() => {
              onPin();
              setNewOrder(true);
            }}
            className="btn btn-primary w-fit"
          >
            Novo pedido pelo robô
          </button>
          {renewals.length > 0 && (
            <PrepareRenewalsButton
              patientIds={[item.patientId]}
              onDone={onPin}
              label={`Preparar renovação (${renewals.length} ${renewals.length === 1 ? "terapia" : "terapias"})`}
            />
          )}
        </div>
      )}

      {orders.length === 0 ? (
        <p className="m-0 mt-4 text-sm text-ink-soft">Nenhum pedido nem guia no sistema. Faça o primeiro pedido pelo robô.</p>
      ) : (
        <ol className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
          {orders.map((order) => (
            <OrderCard key={order.key} order={order} patientId={item.patientId} patientName={item.name} therapyNames={therapyNames} today={today} onPin={onPin} />
          ))}
        </ol>
      )}

      <PatientDocuments patientId={item.patientId} today={today} />

      {newOrder && (
        <PortalRobotRequestDialog
          target={{ kind: "patient", id: item.patientId }}
          onClose={() => setNewOrder(false)}
          onSent={() => {
            setNewOrder(false);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}

const WHEN = new Intl.DateTimeFormat("pt-BR", {
  timeZone: CLINIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function when(iso: string): string {
  const [date, time] = WHEN.format(new Date(iso)).split(", ");
  return `${date} às ${time}`;
}

/** Título do pedido: o que ele é e em que pé está. */
function orderTitle(order: BoardOrder): { title: string; detail: string | null } {
  const n = `Pedido ${order.number}`;
  switch (order.kind) {
    case "guia":
      return { title: `${n} · ${order.guideNumber ? `Guia ${order.guideNumber}` : "Guia registrada"}`, detail: null };
    case "preparo":
      return { title: `${n} · Ainda não enviado ao plano`, detail: "Confira as terapias e envie pelo robô." };
    case "robo":
      return { title: `${n} · Com o robô`, detail: order.job ? `Pedido em ${when(order.job.requestedAt)}` : null };
    case "enviado": {
      const guide = order.guideNumber ? ` · guia do prestador ${order.guideNumber}` : "";
      const check = order.job?.planCheck;
      const seen = check ? ` · conferido no portal em ${when(check.checkedAt)}${check.portalText ? `: ${check.portalText}` : ""}` : "";
      return { title: `${n} · Enviado ao plano`, detail: order.job ? `Em ${when(order.job.finishedAt ?? order.job.requestedAt)}${guide}${seen}` : null };
    }
    default:
      return { title: `${n} · Plano negou`, detail: null };
  }
}

function OrderCard({
  order,
  patientId,
  patientName,
  therapyNames,
  today,
  onPin,
}: {
  order: BoardOrder;
  patientId: string;
  patientName: string;
  therapyNames: Record<string, string>;
  today: string;
  onPin: () => void;
}) {
  const { title, detail } = orderTitle(order);
  return (
    <li className="rounded-xl border border-paper-line-strong px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="m-0 text-base font-extrabold text-ink">{title}</p>
        {order.tissDocumentId ? (
          <OpenGuideButton documentId={order.tissDocumentId} />
        ) : (
          order.kind === "guia" &&
          order.guideNumber &&
          order.entries[0]?.line.current && (
            <CheckNowButton patientId={patientId} authorizationId={order.entries[0].line.current.id} label="Buscar guia TISS no portal" variant="link" />
          )
        )}
      </div>
      {detail && <p className="m-0 mt-0.5 text-sm text-ink-soft">{detail}</p>}
      {order.autoRegistered && <AutoRegisteredNote jobId={order.autoRegistered.jobId} at={order.autoRegistered.at} />}
      {order.tissNotFound && (
        <p className="m-0 mt-0.5 text-sm font-semibold text-status-pending-text">
          O robô não achou esta guia no portal pelo nº do prestador. Confira o número na ficha.
        </p>
      )}
      <ul className="m-0 mt-1 flex list-none flex-col p-0">
        {order.entries.map((entry) => (
          <OrderEntryRow
            key={`${entry.role}:${entry.line.procedureCode}`}
            entry={entry}
            order={order}
            patientName={patientName}
            therapy={therapyNames[entry.line.procedureCode] ?? `Terapia ${entry.line.procedureCode}`}
            today={today}
            onPin={onPin}
          />
        ))}
      </ul>
      {order.kind === "enviado" && (
        <div className="mt-2">
          <CheckNowButton patientId={patientId} label="Conferir no portal agora" />
        </div>
      )}
      {order.robotTargetId && (order.kind === "preparo" || order.kind === "robo") && (
        <div className="mt-2 max-w-xl">
          <PortalRobotPanel key={order.robotTargetId} target={{ kind: "authorization", id: order.robotTargetId }} canRequest={order.kind === "preparo"} />
        </div>
      )}
    </li>
  );
}

/** "Registrado pelo robô em …" com "Desfazer" (volta a guia a pendente para registrar à mão). */
function AutoRegisteredNote({ jobId, at }: { jobId: string; at: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const undo = () =>
    startTransition(async () => {
      const res = await undoAutoRegistration(jobId);
      if (!res.success) return setMessage(res.error);
      setConfirming(false);
      setMessage(res.kept > 0 ? `Desfeito. ${res.kept} guia(s) já com sessão usada ficaram como estavam.` : "Desfeito. Confira e registre a resposta.");
      router.refresh();
    });
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
      <span>Registrado pelo robô em {when(at)}, com o que ele leu no portal.</span>
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} className="min-h-11 font-bold text-ink underline-offset-2 hover:underline">
          Desfazer
        </button>
      ) : (
        <>
          <span className="font-semibold text-ink">Voltar para conferir à mão?</span>
          <button type="button" onClick={undo} disabled={isPending} className="btn btn-secondary">
            {isPending ? "Desfazendo…" : "Sim, desfazer"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={isPending} className="min-h-11 font-bold text-ink underline-offset-2 hover:underline">
            Voltar
          </button>
        </>
      )}
      {message && (
        <span role="status" className="w-full font-semibold text-ink">
          {message}
        </span>
      )}
    </div>
  );
}

/** Abre o PDF da guia TISS que o robô salvou no portal. */
function OpenGuideButton({ documentId }: { documentId: string }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setOpening(true);
    setError(null);
    const res = await getDocumentUrl(documentId);
    setOpening(false);
    if (res.success) window.open(res.url, "_blank", "noopener");
    else setError(res.error);
  };
  return (
    <span className="flex items-center gap-2">
      <button type="button" onClick={open} disabled={opening} className="min-h-11 text-sm font-bold text-ink underline-offset-2 hover:underline">
        {opening ? "Abrindo…" : "Guia TISS (PDF)"}
      </button>
      {error && (
        <span role="alert" className="text-sm font-semibold text-status-negative-text">
          {error}
        </span>
      )}
    </span>
  );
}

function entrySummary(entry: OrderEntry, today: string): string {
  const { line, role } = entry;
  if (role === "pedido" && line.pending) {
    const what = line.pending.previousId || line.current ? "renovação" : "terapia nova";
    return `${line.pending.sessionsAuthorized} sessões pedidas · ${what}`;
  }
  const g = line.current;
  if (!g) return "Sem guia";
  const left = Math.max(0, g.sessionsAuthorized - g.sessionsUsed);
  const ended = g.status !== "ativa" || g.validTo < today;
  return `${left} de ${g.sessionsAuthorized} sessões · ${ended ? "terminou" : "até"} ${shortDate(g.validTo)}`;
}

/** Resposta lida no portal pelo robô → formulário "Resposta do plano" já preenchido. */
function planPrefill(line: BoardLine): RenewalResponsePrefill | undefined {
  const check = line.lastJob?.planCheck;
  if (!check || !isFinalSituation(check.situation) || !line.pending) return undefined;
  const item = planItemFor(check, line.procedureCode);
  const denied = check.situation === "negada" || check.situation === "cancelada" || !item || item.authorized <= 0 || item.canceled;
  const validTo = check.validUntil && check.validUntil < line.pending.validTo ? check.validUntil : null;
  const facts = [
    check.portalText,
    item ? `${item.authorized} de ${item.requested} sessões desta terapia` : "esta terapia não aparece na guia",
    check.password ? `senha ${check.password}` : null,
    check.operatorGuide ? `guia da operadora ${check.operatorGuide}` : null,
    check.validUntil ? `validade ${check.validUntil.split("-").reverse().join("/")}` : null,
    check.tissDocumentId ? "guia TISS salva nos documentos do paciente" : null,
  ].filter(Boolean);
  return {
    outcome: denied ? "negada" : "autorizada",
    guideNumber: check.operatorGuide ?? "",
    sessions: item && item.authorized > 0 ? item.authorized : null,
    validTo,
    note: `Lido no portal em ${when(check.checkedAt)}: ${facts.join(" · ")}.`,
  };
}

function OrderEntryRow({
  entry,
  order,
  patientName,
  therapy,
  today,
  onPin,
}: {
  entry: OrderEntry;
  order: BoardOrder;
  patientName: string;
  therapy: string;
  today: string;
  onPin: () => void;
}) {
  const router = useRouter();
  const [answering, setAnswering] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [isRemoving, startRemove] = useTransition();
  const { line, role } = entry;
  const pendingToRemove = role === "pedido" && order.kind === "preparo" ? line.pending : null;
  const canAnswer = role === "pedido" && order.kind === "enviado" && line.pending && (line.step.kind === "aguardando_plano" || line.step.kind === "plano_respondeu" || line.step.kind === "robo_verificar");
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

  return (
    <li className="flex flex-col gap-2 border-b border-paper-line py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="m-0 text-[15px] font-extrabold text-ink">{therapy}</p>
          <p className="m-0 mt-0.5 text-sm text-ink-soft">
            Código {line.procedureCode} · {entrySummary(entry, today)}
          </p>
        </div>
        <p className={`m-0 text-sm font-bold ${TONE_CLASS[entry.tone]}`}>{done ?? entry.text}</p>
      </div>

      {pendingToRemove && !done && (
        <div className="flex flex-wrap items-center gap-3">
          {!removing ? (
            <button
              type="button"
              onClick={() => {
                onPin();
                setRemoving(true);
              }}
              className="min-h-11 w-fit text-sm font-bold text-ink underline-offset-2 hover:underline"
            >
              Não pedir mais
            </button>
          ) : (
            <>
              <span className="text-sm font-semibold text-ink">Tirar esta terapia do pedido?</span>
              <button type="button" onClick={remove} disabled={isRemoving} className="btn btn-secondary">
                {isRemoving ? "Tirando…" : "Sim, tirar"}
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

      {canAnswer && !done && (
        <button
          type="button"
          onClick={() => {
            onPin();
            setAnswering(true);
          }}
          className={`btn ${line.step.kind === "plano_respondeu" ? "btn-primary" : "btn-secondary"} w-fit`}
        >
          {line.step.kind === "plano_respondeu" ? "Conferir e registrar" : "Registrar resposta do plano"}
        </button>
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
