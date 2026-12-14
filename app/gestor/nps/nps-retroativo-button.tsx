"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// Painel pesado só é baixado quando o gestor clica.
const NpsRetroativoPanel = dynamic(() => import("./nps-retroativo-panel").then((m) => m.NpsRetroativoPanel), { ssr: false });

export function NpsRetroativoButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Enviar pesquisa de satisfação
      </button>
      {open && <NpsRetroativoPanel onClose={() => setOpen(false)} />}
    </>
  );
}
