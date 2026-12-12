"use client";

import { useState, useTransition } from "react";
import { createWelcomeMenuContents, updateChatbotSettings } from "./settings-actions";
import { HelpHint } from "@/components/ui/help-hint";
import { WELCOME_CONTENTS, type WelcomeContentColumn } from "@/lib/welcome-menu-contents-pure";
import { DEFAULT_PARTICULAR_PRICES_IMAGE_PATH } from "@/lib/welcome-menu-pure";
import { browserImageBackend, IMAGE_PRESETS } from "@/lib/compress-image";

export type ChatbotSettingsRow = {
  botEnabled: boolean;
  dailyReplyLimit: number;
  greetingFallback: string | null;
  botAutoResumeHours: number | null;
  handoffResumeMinutes: number;
  pendingSlaMinutes: number;
  agendaStatusNote: string | null;
  particularPricesImageUrl: string | null;
  menuContentSids: Record<WelcomeContentColumn, string | null>;
};


function MenuContentsSection({ sids }: { sids: Record<WelcomeContentColumn, string | null> }) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const configured = WELCOME_CONTENTS.filter((c) => sids[c.column]).length;
  const allConfigured = configured === WELCOME_CONTENTS.length;

  function run(replace: boolean) {
    if (replace && !window.confirm("Criar novos conteúdos na Twilio e passar a usá-los no lugar dos atuais?")) return;
    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await createWelcomeMenuContents(replace);
      if (!result.success) {
        setError(result.error);
        return;
      }
      const parts = [];
      if (result.created.length) parts.push(`Criados: ${result.created.join(", ")}.`);
      if (result.skipped.length) parts.push(`Já existiam: ${result.skipped.join(", ")}.`);
      if (result.failed.length) setError(`Falhou: ${result.failed.map((f) => `${f.label} (${f.error})`).join("; ")}`);
      setMessage(parts.join(" ") || "Nada a criar.");
    });
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
      <div className="flex items-center gap-1">
        <h4 className="m-0">Menu interativo do WhatsApp</h4>
        <HelpHint
          text="Sem estes conteúdos o menu funciona em texto numerado (a pessoa responde com o número). Com eles, aparecem o botão “Ver opções” e os botões de voltar. São mensagens de sessão (a Meta não precisa aprovar); o botão cria só o que falta, então é seguro clicar de novo."
        />
      </div>
      <ul className="m-0 list-none p-0 text-xs">
        {WELCOME_CONTENTS.map((c) => (
          <li key={c.key} className="flex items-center gap-2 py-0.5">
            <span aria-hidden>{sids[c.column] ? "✅" : "▫️"}</span>
            <span className="font-semibold">{c.label}</span>
            <span className="text-ink-faint">{sids[c.column] ? `…${sids[c.column]!.slice(-6)}` : "texto numerado"}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={isPending || allConfigured} onClick={() => run(false)}>
          {isPending ? "Criando…" : "Criar menu interativo"}
        </button>
        {configured > 0 && (
          <button type="button" className="btn btn-secondary" disabled={isPending} onClick={() => run(true)}>
            Recriar
          </button>
        )}
      </div>
      {error && <p className="m-0 text-xs text-status-negative-text">{error}</p>}
      {message && !error && <p className="m-0 text-xs text-status-positive-text">{message}</p>}
    </div>
  );
}

/** Reduz a arte no navegador e entrega JPEG; se não der, segue o original (o servidor valida). */
async function shrinkToJpeg(formData: FormData, field: string) {
  const file = formData.get(field);
  if (!(file instanceof File) || file.size === 0) return;
  const { maxSide, quality } = IMAGE_PRESETS.documento;
  const rendered = await browserImageBackend(file, maxSide, true);
  const blob = await rendered?.encode("image/jpeg", quality);
  if (blob && blob.size < file.size) formData.set(field, new File([blob], "valores.jpg", { type: "image/jpeg" }));
}

export function SettingsPanel({ settings }: { settings: ChatbotSettingsRow }) {
  const [botEnabled, setBotEnabled] = useState(settings.botEnabled);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div>
      <div className="mb-6 flex items-center gap-1">
        <h3 className="m-0">Configurações do Chatbot</h3>
        <HelpHint
          text="O bot ativo/humano de cada conversa fica no cabeçalho do chat, na aba Conversas. O interruptor abaixo é a chave-geral, para pausar todos os atendimentos automáticos de uma vez (ex.: incidente ou suspensão temporária)."
        />
      </div>

      <form
        className="flex max-w-xl flex-col gap-5 rounded-md border border-paper-line-strong bg-paper/60 p-5"
        action={(formData) => {
          setError(null);
          setSaved(false);
          startTransition(async () => {
            await shrinkToJpeg(formData, "particularPricesImage");
            const result = await updateChatbotSettings(formData);
            if (!result.success) {
              setError(result.error);
              return;
            }
            setSaved(true);
          });
        }}
      >
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            name="botEnabled"
            checked={botEnabled}
            onChange={(e) => setBotEnabled(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-sm">
            <span className="inline-flex items-center gap-1 font-semibold">
              Bot ativo globalmente
            </span>
            <span className="block text-xs font-normal text-ink-faint">
              Desligado, nenhuma conversa recebe resposta automática.
            </span>
          </span>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Teto diário de respostas automáticas por telefone
            <HelpHint text="Limite de respostas do bot de FAQ por número de telefone por dia, para conter custo de API em caso de loop ou uso abusivo. Ao atingir o teto, a conversa cai para a resposta padrão de boas-vindas." />
          </span>
          <input
            type="number"
            name="dailyReplyLimit"
            min={1}
            defaultValue={settings.dailyReplyLimit}
            className="input max-w-[160px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Saudação de fallback (opcional)
            <HelpHint text="Mensagem enviada quando nenhum outro fluxo do bot reconhece o pedido (ex.: Gemini indisponível ou teto diário atingido). Em branco, usa o texto padrão do sistema." />
          </span>
          <textarea
            name="greetingFallback"
            rows={4}
            defaultValue={settings.greetingFallback ?? ""}
            placeholder="Deixe em branco para usar o texto padrão do sistema"
            className="input"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Situação atual da agenda (aparece no assistente)
            <HelpHint text="É a única fonte que o assistente usa para responder “tem vaga?”, “qual a previsão?” e pedidos de lista de espera. Em branco, ele não promete prazo nem vaga e passa a dúvida para a recepção. Atualize sempre que a agenda mudar." />
          </span>
          <textarea
            name="agendaStatusNote"
            rows={3}
            maxLength={600}
            defaultValue={settings.agendaStatusNote ?? ""}
            placeholder="Ex.: Agenda em montagem; previsão de início das sessões em novembro. Novas famílias entram na lista de espera."
            className="input"
          />
        </label>

        <div className="flex flex-col gap-2 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            <label htmlFor="particularPricesImage">Imagem de valores particulares</label>
            <HelpHint text="Arte enviada na opção Atendimento particular > Valores das sessões. Os preços do texto vêm da tabela do convênio Particular: troque a imagem junto sempre que um valor mudar." />
          </span>
          <div className="flex items-center gap-3">
            <a
              href={settings.particularPricesImageUrl ?? DEFAULT_PARTICULAR_PRICES_IMAGE_PATH}
              target="_blank"
              rel="noreferrer"
              className="shrink-0"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={settings.particularPricesImageUrl ?? DEFAULT_PARTICULAR_PRICES_IMAGE_PATH}
                alt="Imagem enviada hoje pelo bot (abre em tamanho real)"
                width={80}
                height={80}
                loading="lazy"
                className="h-20 w-20 rounded-md border border-line object-cover"
              />
            </a>
            <div className="flex min-w-0 flex-col gap-2">
              <input
                id="particularPricesImage"
                type="file"
                name="particularPricesImage"
                accept="image/jpeg,image/png"
                className="input"
              />
              <span className="font-normal">JPEG ou PNG. A troca vale ao salvar as configurações.</span>
              {settings.particularPricesImageUrl && (
                <label className="flex items-center gap-2 font-normal">
                  <input type="checkbox" name="resetParticularPricesImage" className="h-4 w-4" />
                  Voltar para a imagem padrão
                </label>
              )}
            </div>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Retomada automática do bot em conversas escaladas (horas)
            <HelpHint text="Quando uma conversa é escalada para um humano e ninguém responde nesse prazo, o bot volta a atender sozinho (rodado a cada hora). 0 = desligado: a conversa só reabre manualmente pela recepção." />
          </span>
          <input
            type="number"
            name="botAutoResumeHours"
            min={0}
            defaultValue={settings.botAutoResumeHours ?? 0}
            className="input max-w-[160px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Oferecer retomar o fluxo após pedido de atendente (minutos)
            <HelpHint text="Quem pede atendente no meio do agendamento e não é atendido nesse prazo (em horário comercial, sem humano respondendo) recebe: 'quer continuar de onde paramos?'. O bot só volta se a pessoa responder SIM ou MENU. 0 = desligado." />
          </span>
          <input
            type="number"
            name="handoffResumeMinutes"
            min={0}
            defaultValue={settings.handoffResumeMinutes}
            className="input max-w-[160px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-faint">
          <span className="flex items-center gap-1">
            Alerta de conversa pendente sem resposta (minutos)
            <HelpHint text="Conversa escalada que ninguém respondeu nesse prazo (em horário comercial) gera um novo aviso para a equipe, uma vez por escalonamento. 0 = desligado." />
          </span>
          <input
            type="number"
            name="pendingSlaMinutes"
            min={0}
            defaultValue={settings.pendingSlaMinutes}
            className="input max-w-[160px]"
          />
        </label>

        {error && <p className="text-xs text-status-negative-text">{error}</p>}
        {saved && !error && <p className="text-xs text-status-positive-text">Configurações salvas.</p>}

        <button type="submit" disabled={isPending} className="btn btn-primary w-fit">
          {isPending ? "Salvando…" : "Salvar configurações"}
        </button>
      </form>

      <div className="mt-6">
        <MenuContentsSection sids={settings.menuContentSids} />
      </div>
    </div>
  );
}
