"use client";

import { useEffect } from "react";

/** Abre a ficha já na seção clicada na lista (?secao=pendencias|cadastro|situacao). */
export function ScrollToSection({ id }: { id: string | null }) {
  useEffect(() => {
    if (!id) return;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id]);
  return null;
}
