"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { previewNpsRetroativo, sendNpsRetroativoBatch } from "./actions";
import type { RetroItem, RetroSkipped } from "@/lib/nps-retroativo-pure";
import { RETRO_SKIP_TEXT, maskPhone } from "@/lib/nps-retroativo-pure";

type Preview = { eligible: RetroItem[]; skipped: RetroSkipped[]; templateReady: boolean; windowOpen: boolean };
type Outcome = { sent: number; failed: { patientId: string; patientName: string; reason: string }[] };

const BATCH = 10;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Painel lateral: prévia das famílias e envio da pesquisa de espaço e equipe pelo WhatsApp. */
export function NpsRetroativoPanel({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setError(null);
    setPreview(null);
    const res = await previewNpsRetroativo();
    if (!res.ok) return setError(res.error);
    setPreview(res);
    // "Nunca receberam" vêm marcadas; reenvios, não.
    setChecked(new Set(res.eligible.filter((i) => i.tipo === "nunca").map((i) => i.patientId)));
  }, []);

  useEffect(() => {
    void load();
    closeRef.current?.focus();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !sending && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const groups = useMemo(() => {
    const all = preview?.eligible ?? [];
    return { nunca: all.filter((i) => i.tipo === "nunca"), reenvio: all.filter((i) => i.tipo === "reenvio") };
  }, [preview]);

  const blocked = preview && (!preview.templateReady ? "template" : !preview.windowOpen ? "horario" : null);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function setGroup(items: RetroItem[], on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev);
      items.forEach((i) => (on ? next.add(i.patientId) : next.delete(i.patientId)));
      return next;
    });
  }

  async function send() {
    if (sending || checked.size === 0) return;
    const ids = [...checked];
    setSending(true);
    setOutcome(null);
    setProgress(0);
    const total: Outcome = { sent: 0, failed: [] };
    for (let i = 0; i < ids.length; i += BATCH) {
      const res = await sendNpsRetroativoBatch(ids.slice(i, i + BATCH));
      if (!res.ok) {
        total.failed.push(...ids.slice(i).map((id) => ({ patientId: id, patientName: "", reason: res.error })));
        break;
      }
      if (res.blocked) {
        setError(res.blocked === "template" ? "O template do WhatsApp ainda não está configurado." : "Envio liberado das 8h às 20h.");
        break;
      }
      total.sent += res.sent;
      total.failed.push(...res.failed);
      setProgress(Math.min(ids.length, i + BATCH));
    }
    setOutcome(total);
    setSending(false);
    await load();
  }

  const count = checked.size;

  return (
    <aside
      role="dialog"
      aria-label="Enviar pesquisa de satisfação"
      className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-lg flex-col border-l bg-paper shadow-2xl print:hidden"
      style={{ borderColor: "var(--color-divider)" }}
    >
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: "var(--color-divider)" }}>
        <h2 className="m-0 text-base font-bold">Enviar pesquisa de satisfação</h2>
        <button ref={closeRef} type="button" aria-label="Fechar" disabled={sending} className="btn btn-secondary p-2" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && (
          <p role="alert" className="mb-3 text-sm" style={{ color: "var(--status-falta)" }}>
            {error}
          </p>
        )}

        {preview === null && !error && (
          <div className="flex flex-col gap-2" aria-busy>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-md" style={{ background: "var(--color-surface)" }} />
            ))}
          </div>
        )}

        {preview && blocked === "template" && (
          <p className="mb-3 rounded-md border p-3 text-sm" style={{ borderColor: "var(--color-divider)" }}>
            Falta o modelo de mensagem aprovado no WhatsApp. Peça para configurar a variável <strong>TWILIO_NPS_RETRO_TEMPLATE_CONTENT_SID</strong>; depois é só voltar aqui.
          </p>
        )}
        {preview && blocked === "horario" && (
          <p className="mb-3 rounded-md border p-3 text-sm" style={{ borderColor: "var(--color-divider)" }}>
            Envio liberado das 8h às 20h (horário de Brasília). Volte nesse horário.
          </p>
        )}

        {outcome && (
          <div role="status" aria-live="polite" className="mb-3 rounded-md border p-3 text-sm" style={{ borderColor: "var(--color-divider)" }}>
            <strong>{outcome.sent} enviada(s)</strong>
            {outcome.failed.length > 0 && <>, {outcome.failed.length} falharam. A lista abaixo já mostra só quem falta.</>}
            {outcome.failed.slice(0, 5).map((f) => (
              <p key={f.patientId} className="m-0 text-xs text-ink-soft">
                {f.patientName || "Família"}: {f.reason}
              </p>
            ))}
          </div>
        )}

        {preview && preview.eligible.length === 0 && (
          <p className="text-sm text-ink-soft">Todas as famílias elegíveis já receberam ou responderam a pesquisa.</p>
        )}

        {([
          ["Nunca receberam", groups.nunca],
          ["Sem resposta, reenviar", groups.reenvio],
        ] as const).map(([title, items]) =>
          items.length === 0 ? null : (
            <section key={title} className="mb-4">
              <div className="flex items-center justify-between gap-2 pb-1">
                <h3 className="m-0 text-sm font-semibold">
                  {title} ({items.length})
                </h3>
                <span className="flex gap-1">
                  <button type="button" className="btn btn-ghost text-xs" onClick={() => setGroup(items, true)}>
                    Marcar todas
                  </button>
                  <button type="button" className="btn btn-ghost text-xs" onClick={() => setGroup(items, false)}>
                    Limpar
                  </button>
                </span>
              </div>
              <ul className="m-0 list-none p-0">
                {items.map((i) => (
                  <li key={i.patientId} className="border-b" style={{ borderColor: "var(--color-divider)" }}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
                      <input type="checkbox" className="mt-1 h-5 w-5" checked={checked.has(i.patientId)} onChange={() => toggle(i.patientId)} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{i.patientName}</span>
                        <span className="block text-xs text-ink-soft">
                          {i.guardianName} · {maskPhone(i.phone)}
                        </span>
                        <span className="block text-xs text-ink-faint">
                          {i.origin === "avaliacao" ? "1ª avaliação" : "Anamnese"} em {fmtDate(i.originAt)}
                          {i.patientStatus ? ` · ${i.patientStatus}` : ""}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ),
        )}

        {preview && preview.skipped.length > 0 && (
          <section>
            <button type="button" className="btn btn-ghost text-xs" aria-expanded={showSkipped} onClick={() => setShowSkipped((v) => !v)}>
              Não serão enviadas ({preview.skipped.length})
            </button>
            {showSkipped && (
              <ul className="m-0 mt-1 list-none p-0 text-xs text-ink-soft">
                {preview.skipped.map((s) => (
                  <li key={s.patientId} className="py-1">
                    <strong>{s.patientName}</strong>: {RETRO_SKIP_TEXT[s.reason]}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      <footer className="border-t p-4" style={{ borderColor: "var(--color-divider)" }}>
        <button type="button" className="btn btn-gold w-full" disabled={sending || count === 0 || !preview || Boolean(blocked)} onClick={() => void send()}>
          {sending ? `Enviando… ${progress} de ${checked.size}` : count === 0 ? "Marque ao menos uma família" : `Enviar para ${count} ${count === 1 ? "família" : "famílias"}`}
        </button>
        <p className="m-0 mt-2 text-center text-xs text-ink-faint">As famílias respondem pelo próprio WhatsApp, em 2 notas de 1 a 5.</p>
      </footer>
    </aside>
  );
}
