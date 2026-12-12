"use client";

import { useState, useEffect, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { signIn } from "./actions";
import { requestFamilyOtp, verifyFamilyOtp, resolveInviteToken } from "./otp-actions";
import { formatCpfMask, formatPhoneMask } from "@/lib/masks";
import { RecoverPassword } from "./recover-password";

export function LoginForm() {
  const searchParams = useSearchParams();
  // /login?blocked=true: o middleware encerrou a sessão de um colaborador desativado (ver lib/profile-access.ts).
  const [error, setError] = useState<string | null>(() =>
    searchParams?.get("blocked") === "true"
      ? "Seu acesso está desativado. Fale com o gestor da clínica."
      : searchParams?.get("expired") === "true"
        ? "Sessão encerrada automaticamente às 19h. Entre novamente."
        : null,
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // /login?perfil=familia abre direto na aba Família (link do convite por WhatsApp e do QR da TV).
  const [mode, setMode] = useState<"email" | "otp">(() =>
    searchParams?.get("perfil") === "familia" || searchParams?.get("convite") ? "otp" : "email",
  );
  const [recovering, setRecovering] = useState(() => searchParams?.get("mode") === "recovery");

  const [phone, setPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [cpf, setCpf] = useState("");
  const [phoneSubmitted, setPhoneSubmitted] = useState(false);
  const [requiresCpf, setRequiresCpf] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  useEffect(() => {
    if (searchParams?.get("expired") === "true") {
      setError("Sua sessão expirou por inatividade. Por favor, faça login novamente.");
    }
    if (searchParams?.get("mode") === "recovery") {
      setRecovering(true);
      setMode("email");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!phoneSubmitted || resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer((t) => t - 1), 1000);
    return () => clearInterval(interval);
  }, [phoneSubmitted, resendTimer]);

  // Convite por WhatsApp: o token devolve o telefone, o campo já vem preenchido e basta 1 toque para receber o código.
  const inviteToken = searchParams?.get("convite") ?? null;
  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    resolveInviteToken(inviteToken).then((r) => {
      if (!cancelled && r) setPhone(formatPhoneMask(r.phone));
    });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhone(formatPhoneMask(e.target.value));
  };

  const handleRequestOtp = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await requestFamilyOtp(phone);
      if (!res.success) {
        setError(res.error || "Erro ao solicitar código.");
      } else {
        setPhoneSubmitted(true);
        setResendTimer(60);
        setSuccessMsg(res.message || "Código enviado com sucesso!");
      }
    });
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await verifyFamilyOtp(phone, otpCode, requiresCpf ? cpf : undefined);
      if (!res.success) {
        setError(res.error || "Erro ao verificar código.");
        if (res.requiresCpf) setRequiresCpf(true);
      }
    });
  };

  const handleResendOtp = () => {
    if (resendTimer > 0 || isPending) return;
    setError(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await requestFamilyOtp(phone);
      if (!res.success) {
        setError(res.error || "Erro ao reenviar código.");
      } else {
        setResendTimer(60);
        setSuccessMsg("Um novo código de 6 dígitos foi enviado!");
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex rounded-md border border-paper-line-strong p-1 bg-paper-darker text-xs">
        <button
          type="button"
          onClick={() => {
            setMode("email");
            setRecovering(false);
            setError(null);
            setSuccessMsg(null);
          }}
          className={`flex-1 py-1.5 rounded-sm font-medium transition-colors ${
            mode === "email" ? "bg-paper text-ink shadow-sm" : "text-ink-soft hover:text-ink"
          }`}
        >
          Equipe
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("otp");
            setRecovering(false);
            setError(null);
            setSuccessMsg(null);
          }}
          className={`flex-1 py-1.5 rounded-sm font-medium transition-colors ${
            mode === "otp" ? "bg-paper text-ink shadow-sm" : "text-ink-soft hover:text-ink"
          }`}
        >
          Família (SMS / OTP)
        </button>
      </div>

      {mode === "email" && recovering ? (
        <RecoverPassword onBack={() => setRecovering(false)} />
      ) : mode === "email" ? (
        <form
          className="flex flex-col gap-4"
          action={(formData) => {
            setError(null);
            setSuccessMsg(null);
            startTransition(async () => {
              const result = await signIn(formData);
              if (result && !result.success) {
                setError(result.error);
              }
            });
          }}
        >
          <div>
            <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="identifier">
              CPF ou e-mail
            </label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              placeholder="000.000.000-00 ou seu@email.com"
              autoComplete="username"
              required
              className="mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-chart"
            />
            <span className="mt-1 block text-[11px] text-ink-soft text-left">
              Colaboradores novos entram com CPF; contas antigas ainda podem usar e-mail.
            </span>
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="password">
                Senha
              </label>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRecovering(true);
                }}
                className="text-[11px] text-ink-soft hover:text-ink transition-colors underline-offset-2 hover:underline"
              >
                Esqueci / Primeiro acesso
              </button>
            </div>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-chart"
            />
          </div>
          <button
            type="submit"
            disabled={isPending}
            className="rounded-md bg-chart px-4 py-2 text-sm font-medium text-paper disabled:opacity-50 transition-opacity flex items-center justify-center gap-2"
          >
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isPending ? "Entrando…" : "Entrar"}
          </button>

          <button
            type="button"
            onClick={() => {
              setError(null);
              setRecovering(true);
            }}
            className="text-xs text-ink-soft hover:text-ink underline"
          >
            Esqueci minha senha / Primeiro acesso
          </button>

          {error && (
            <div className="rounded bg-status-negative-soft p-2.5 text-xs text-status-negative-text border border-status-negative text-left">
              {error}
            </div>
          )}
        </form>
      ) : null}

      {mode === "otp" && (
        <div className="flex flex-col gap-4">
          {!phoneSubmitted ? (
            <form onSubmit={handleRequestOtp} className="flex flex-col gap-4 text-left">
              <div>
                <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="phone">
                  Telefone (SMS) do Responsável
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  placeholder="(11) 99999-9999"
                  value={phone}
                  onChange={handlePhoneChange}
                  required
                  autoFocus
                  className="mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-chart"
                />
                <span className="mt-1 block text-[11px] text-ink-soft">
                  Utilize o mesmo número cadastrado na recepção da clínica.
                </span>
              </div>

              <button
                type="submit"
                disabled={isPending || phone.replace(/\D/g, "").length < 10}
                className="rounded-md bg-chart px-4 py-2 text-sm font-medium text-paper disabled:opacity-50 transition-opacity flex items-center justify-center gap-2"
              >
                {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isPending ? "Verificando cadastro…" : "Receber Código de Acesso"}
              </button>

              {error && (
                <div className="rounded bg-status-pending-soft p-3 text-xs text-status-pending-text border border-status-pending leading-relaxed">
                  ⚠️ {error}
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4 text-left">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="otp_code">
                    Código de 6 dígitos
                  </label>
                  <span className="text-xs text-ink-soft">Enviado para {phone}</span>
                </div>
                <input
                  id="otp_code"
                  name="otp_code"
                  type="text"
                  placeholder="123456"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  required
                  autoFocus
                  className="mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-center text-xl tracking-widest text-ink font-mono focus:outline-none focus:ring-1 focus:ring-chart"
                />
              </div>

              {requiresCpf && (
                <div>
                  <label className="text-xs font-medium uppercase tracking-wide text-ink-soft" htmlFor="cpf">
                    CPF do responsável
                  </label>
                  <input
                    id="cpf"
                    name="cpf"
                    type="text"
                    placeholder="000.000.000-00"
                    maxLength={14}
                    value={cpf}
                    onChange={(e) => setCpf(formatCpfMask(e.target.value))}
                    required
                    className="mt-1 w-full rounded-md border border-paper-line-strong bg-paper px-3 py-2 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-chart"
                  />
                  <span className="mt-1 block text-[11px] text-ink-soft">
                    Primeiro acesso: confirme o CPF cadastrado na recepção da clínica.
                  </span>
                </div>
              )}

              {successMsg && (
                <div className="rounded bg-status-positive-soft p-2.5 text-xs text-status-positive-text border border-status-positive">
                  ✓ {successMsg}
                </div>
              )}

              {error && (
                <div className="rounded bg-status-negative-soft p-2.5 text-xs text-status-negative-text border border-status-negative">
                  ⚠️ {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isPending || otpCode.length !== 6 || (requiresCpf && cpf.replace(/\D/g, "").length !== 11)}
                className="rounded-md bg-chart px-4 py-2 text-sm font-medium text-paper disabled:opacity-50 transition-opacity flex items-center justify-center gap-2"
              >
                {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isPending ? "Validando…" : "Confirmar e Entrar"}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendTimer > 0 || isPending}
                  className="text-ink-soft hover:text-ink disabled:opacity-50 underline"
                >
                  {resendTimer > 0 ? `Reenviar código em ${resendTimer}s` : "Reenviar código"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPhoneSubmitted(false);
                    setOtpCode("");
                    setCpf("");
                    setRequiresCpf(false);
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className="text-ink-soft hover:text-ink underline"
                >
                  Alterar telefone
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
