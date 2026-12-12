import type { ReactNode } from "react";
import { HelpHint } from "@/components/ui/help-hint";

/**
 * Cabeçalho ÚNICO de página (todos os módulos).
 *
 * O módulo e a aba ativa já aparecem na barra de cima, então repetir o nome
 * da aba como título só gasta altura (Lei de Hick). Por isso:
 *  - `hideTitle`: o h1 continua no DOM (leitor de tela) mas fica invisível.
 *    Use em página que é uma aba/submenu do módulo.
 *  - sem `hideTitle`: o título aparece pequeno, como contexto — para telas de
 *    detalhe, onde o nome identifica o registro (paciente, plano, competência).
 *  - `context`: chip com o que decide algo (mês, paciente selecionado).
 *  - `description`: vira o "?" ao lado; só fica à vista com `descriptionVisible`
 *    (dado dinâmico ou aviso que não pode ser escondido).
 *  - `actions`: lado direito; no máximo UM botão primário, o resto secundário.
 */
export function PageHeader({
  title,
  hideTitle = false,
  context,
  description,
  descriptionVisible = false,
  actions,
}: {
  title: string;
  hideTitle?: boolean;
  context?: ReactNode;
  description?: ReactNode;
  descriptionVisible?: boolean;
  actions?: ReactNode;
}) {
  const hasDescription = description !== undefined && description !== null && description !== "";
  const hasContext = context !== undefined && context !== null && context !== false && context !== "";
  const hasActions = actions !== undefined && actions !== null && actions !== false;
  const showHint = hasDescription && !descriptionVisible;

  // Nada a mostrar além do título invisível: não ocupa altura nenhuma.
  if (hideTitle && !hasContext && !hasActions && !showHint && !(hasDescription && descriptionVisible)) {
    return (
      <header>
        <h1 className="sr-only">{title}</h1>
      </header>
    );
  }

  return (
    <header className="px-6 py-3 sm:px-10">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1
            className={
              hideTitle ? "sr-only" : "text-lg font-semibold leading-tight text-ink sm:text-xl"
            }
          >
            {title}
          </h1>
          {hasContext ? (
            <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-neutral-200 bg-surface px-3 py-1 text-sm font-semibold text-ink">
              {context}
            </span>
          ) : null}
          {showHint ? <HelpHint text={description} label={`Sobre ${title}`} side="bottom" /> : null}
        </div>
        {hasActions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {hasDescription && descriptionVisible ? (
        <p className="mt-1 text-xs text-ink-soft">{description}</p>
      ) : null}
    </header>
  );
}
