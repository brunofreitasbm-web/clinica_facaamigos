export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-5xl animate-pulse flex-col gap-4 p-6" aria-label="Carregando recebimentos">
      <div className="h-11 rounded-xl bg-neutral-200" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-neutral-200" />
        ))}
      </div>
      <div className="h-64 rounded-xl bg-neutral-200" />
    </div>
  );
}
