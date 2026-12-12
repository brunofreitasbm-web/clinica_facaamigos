import { CalendarClock, X, Plus, Search } from "lucide-react";

export function TodayAgendaLoading() {
  return (
    <div className="space-y-3 py-2" role="status" aria-label="Carregando sessões">
      {[1, 2, 3].map((n) => (
        <div key={n} className="h-20 w-full animate-pulse rounded-lg bg-neutral-200/80 border border-neutral-200" />
      ))}
    </div>
  );
}

export function TodayAgendaNoMatches({ onClear }: { onClear: () => void }) {
  return (
    <div className="my-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-neutral-100/70 p-8 text-center shadow-2xs">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-neutral-200/80 text-ink-soft">
        <Search className="h-6 w-6" />
      </div>
      <h4 className="text-sm font-semibold text-ink">Nenhum atendimento corresponde aos filtros selecionados.</h4>
      <button
        type="button"
        onClick={onClear}
        className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-teal-700 focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2 cursor-pointer transition-colors"
      >
        <X className="h-3.5 w-3.5" />
        Limpar filtros
      </button>
    </div>
  );
}

function openNovaSessao() {
  const btn = document.querySelector<HTMLButtonElement>('button[title="Agendar nova sessão (Ctrl+N)"]');
  if (btn) btn.click();
  else {
    window.location.hash = "#nova-sessao";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}

export function TodayAgendaNoSessions() {
  return (
    <div className="my-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-neutral-100/70 p-8 text-center shadow-2xs">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
        <CalendarClock className="h-6 w-6" />
      </div>
      <h4 className="text-sm font-semibold text-ink">Nenhuma sessão agendada para este dia.</h4>
      <button
        type="button"
        onClick={openNovaSessao}
        className="mt-4 inline-flex items-center gap-2 rounded-md bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-teal-700 focus:outline-none focus-visible:outline-2 focus-visible:outline-teal-600 focus-visible:outline-offset-2 cursor-pointer transition-colors"
      >
        <Plus className="h-4 w-4" />
        + Agendar primeira sessão
      </button>
    </div>
  );
}
