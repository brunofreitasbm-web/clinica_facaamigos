export default function Loading() {
  return (
    <main className="flex flex-1 flex-col gap-4 p-5 sm:p-10" aria-busy="true" aria-label="Abrindo a avaliação">
      <div className="h-8 w-2/3 animate-pulse rounded-md bg-paper-line" />
      <div className="h-12 w-full animate-pulse rounded-md bg-paper-line" />
      <div className="h-64 w-full animate-pulse rounded-xl bg-paper-line" />
    </main>
  );
}
