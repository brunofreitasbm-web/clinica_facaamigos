export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-5xl animate-pulse flex-col gap-4 p-6" aria-label="Carregando particulares">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-20 rounded-xl bg-neutral-200" />
      ))}
    </div>
  );
}
