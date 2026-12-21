"use client";

import { useState, useTransition } from "react";
import { claimFamilyCoupon } from "./family-coupon-actions";

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Belem" });
}

const RULE = "60% de desconto no Playground ou no Circuito. Uso único.";

/**
 * Cupom de 60% dentro do próprio post do Mural. Um botão quando ainda não pegou; o código grande quando já pegou.
 * Sem e-mail cadastrado, o mesmo botão vem com um campo de e-mail.
 */
type Props =
  | { patientId: string; state: "pegar"; needsEmail: boolean }
  | { patientId: string; state: "issued"; code: string; expiresAt: string }
  | { patientId: string; state: "redeemed" }
  | { patientId: string; state: "expired" };

export function FamilyCouponCard(props: Props) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (props.state === "redeemed" || props.state === "expired") {
    return (
      <p className="text-sm text-ink m-0">
        {props.state === "redeemed" ? "Seu cupom de 60% já foi usado. Obrigado pela visita!" : "Seu cupom de 60% venceu."}
      </p>
    );
  }

  if (props.state === "issued") {
    return (
      <div style={{ border: "1px dashed var(--color-accent-2-600)", borderRadius: "var(--radius-md)", padding: 12 }}>
        <p style={{ fontFamily: "monospace", fontSize: 26, fontWeight: 900, letterSpacing: ".05em", margin: 0 }}>{props.code}</p>
        <p className="text-sm text-ink m-0">Mostre no caixa. {RULE} Vale até {fmt(props.expiresAt)}.</p>
      </div>
    );
  }

  const needsEmail = props.needsEmail;
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await claimFamilyCoupon(props.patientId, needsEmail ? email : undefined);
          setError(r.success ? null : (r.error ?? "Erro ao gerar o cupom."));
        });
      }}
    >
      {needsEmail && (
        <input
          type="email"
          required
          inputMode="email"
          autoComplete="email"
          placeholder="seu@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="input flex-1"
          aria-label="Seu e-mail"
        />
      )}
      <button type="submit" disabled={pending} className="btn">
        {pending ? "Gerando…" : "Pegar meu cupom"}
      </button>
      {error && (
        <p role="alert" className="text-sm m-0" style={{ width: "100%", color: "var(--color-status-negative-text)" }}>
          {error}
        </p>
      )}
    </form>
  );
}
