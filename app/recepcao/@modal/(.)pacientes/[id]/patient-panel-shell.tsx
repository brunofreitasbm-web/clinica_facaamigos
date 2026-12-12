"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";

export function PatientPanelShell({ children, hardNavigateTo }: { children?: ReactNode; hardNavigateTo?: string }) {
  const router = useRouter();

  useEffect(() => {
    if (hardNavigateTo) {
      window.location.assign(hardNavigateTo);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") router.back();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [router, hardNavigateTo]);

  if (hardNavigateTo) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-black/40"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) router.back();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ficha do paciente"
        className="relative flex h-full w-[min(1500px,96vw)] flex-col overflow-y-auto bg-paper p-5 shadow-2xl"
      >
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Fechar ficha"
          className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-ink-soft hover:bg-paper-line-strong hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>
        {children}
      </div>
    </div>
  );
}
