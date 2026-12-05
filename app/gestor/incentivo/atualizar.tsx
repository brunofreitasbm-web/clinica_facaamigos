"use client";

import { useEffect, useRef } from "react";
import { atualizarIncentivo } from "./actions";

/** Ao abrir o painel, apura o que aconteceu desde a última vez (pagamentos e presença). Sem botão. */
export function AtualizarAoAbrir() {
  const feito = useRef(false);
  useEffect(() => {
    if (feito.current) return;
    feito.current = true;
    void atualizarIncentivo();
  }, []);
  return null;
}
