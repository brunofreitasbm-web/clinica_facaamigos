"use client";

import { useEffect } from "react";

// O global-error substitui o layout raiz e não carrega o globals.css: por isso as
// cores da marca vão inline (os tokens var(--color-*) não existem aqui).
const COLORS = {
  fundo: "#f7f5f2", // ui-exempt: global-error não carrega globals.css (sem tokens)
  cartao: "#ffffff", // ui-exempt: global-error não carrega globals.css (sem tokens)
  borda: "#cdd1d6", // ui-exempt: global-error não carrega globals.css (sem tokens)
  texto: "#1a3f35", // ui-exempt: global-error não carrega globals.css (sem tokens)
  textoSuave: "#3f4955", // ui-exempt: global-error não carrega globals.css (sem tokens)
  erro: "#8a1f1f", // ui-exempt: global-error não carrega globals.css (sem tokens)
  marca: "#065264", // ui-exempt: global-error não carrega globals.css (sem tokens)
};

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global] falha crítica de renderização:", error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          minHeight: "100vh",
          margin: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: COLORS.fundo,
          color: COLORS.texto,
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 440,
            width: "100%",
            background: COLORS.cartao,
            border: `1px solid ${COLORS.borda}`,
            borderRadius: 16,
            padding: 24,
            textAlign: "center",
          }}
        >
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 8px", color: COLORS.erro }}>
            Não foi possível carregar o sistema
          </h2>
          <p style={{ fontSize: 14, margin: "0 0 24px", color: COLORS.textoSuave }}>
            Nada foi alterado. Toque em &ldquo;Tentar de novo&rdquo;; se continuar, avise o suporte.
          </p>
          <button // ui-exempt: sem globals.css aqui, o botão usa estilo inline
            type="button"
            onClick={() => reset()}
            style={{
              minHeight: 48,
              padding: "0 24px",
              border: "none",
              borderRadius: 999,
              background: COLORS.marca,
              color: COLORS.cartao,
              fontSize: 15,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Tentar de novo
          </button>
        </div>
      </body>
    </html>
  );
}
