import {
  buildAnamneseSections,
  getPresentedItems,
  type AnamneseRecord,
} from "@/lib/anamnese-fields";

export function AnamneseRecordView({ record }: { record: AnamneseRecord }) {
  const sections = buildAnamneseSections(record);
  const presented = getPresentedItems(record);
  const freeText = record.freeText?.trim() || null;

  if (sections.length === 0 && presented.length === 0 && !freeText) {
    return (
      <p className="rounded-lg bg-paper-surface p-4 text-sm text-ink-faint">
        Nenhum detalhe clínico preenchido nesta anamnese.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => (
        <div
          key={section.title}
          className="rounded-lg border border-paper-line bg-paper-surface/60 p-4"
        >
          <h5 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
            {section.title}
          </h5>
          <div className="mt-3 flex flex-col gap-3">
            {section.items.map((item) => (
              <div key={item.label}>
                <p className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                  {item.label}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      ))}

      {freeText && (
        <div className="rounded-lg border border-paper-line bg-paper-surface/60 p-4">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Observações do Avaliador
          </h5>
          <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{freeText}</p>
        </div>
      )}

      {presented.length > 0 && (
        <div className="rounded-lg border border-paper-line bg-paper-surface/60 p-4">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Apresentado à Família
          </h5>
          <div className="mt-2 flex flex-wrap gap-2">
            {presented.map((label) => (
              <span
                key={label}
                className="rounded-full border border-paper-line bg-paper px-2.5 py-1 text-xs text-ink-soft"
              >
                ✓ {label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
